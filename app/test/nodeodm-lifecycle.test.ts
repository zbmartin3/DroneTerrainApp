import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import type { CommandRunner } from "../../pipeline/src/command.ts";
import {
  STALE_MOUNT_DEFERRED_MESSAGE,
  ensureNodeOdm,
  readSharedNodeOdmIdleState,
  runtimeMountsAreStale,
} from "../../pipeline/src/lifecycle.ts";
import { defaultWorkspaceRoot, legacyWorkspaceRoot } from "../../pipeline/src/legacy-paths.ts";
import { workspaceRoot } from "../electron/workspace.ts";

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "m4", "nodeodm-lifecycle");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "life-"));
}

function staleMounts(legacyRuntime: string): unknown[] {
  return [
    { Type: "bind", Source: legacyRuntime, Destination: "/var/www/data", RW: true },
    { Type: "bind", Source: legacyRuntime, Destination: legacyRuntime, RW: true },
  ];
}

function currentMounts(runtimeDir: string): unknown[] {
  return [
    { Type: "bind", Source: runtimeDir, Destination: "/var/www/data", RW: true },
    { Type: "bind", Source: runtimeDir, Destination: runtimeDir, RW: true },
  ];
}

function photoMount(sourceDir: string): unknown {
  return { Type: "bind", Source: sourceDir, Destination: sourceDir, RW: false };
}

function writeExistingOverride(override: string, sourceDir: string): string {
  const yaml = [
    "# Generated per job. Bind mount only. Not a named volume.",
    "services:",
    "  nodeodm:",
    "    volumes:",
    "      - type: bind",
    `        source: ${JSON.stringify(sourceDir)}`,
    `        target: ${JSON.stringify(sourceDir)}`,
    "        read_only: true",
    "",
  ].join("\n");
  fs.writeFileSync(override, yaml, "utf8");
  return yaml;
}

function scriptedRunner(state: {
  mounts: unknown[];
  calls: string[];
  composeUps: string[];
}): CommandRunner {
  return async (command, args) => {
    state.calls.push(`${command} ${args.join(" ")}`);
    if (command === "docker" && args[0] === "compose" && args.includes("ps")) {
      return { stdout: "abc123nodeodm\n", stderr: "" };
    }
    if (command === "docker" && args[0] === "inspect") {
      return { stdout: JSON.stringify(state.mounts), stderr: "" };
    }
    if (command === "docker" && args[0] === "compose" && args.includes("up")) {
      state.composeUps.push(args.join(" "));
      return { stdout: "", stderr: "" };
    }
    if (command === "docker" && args[0] === "exec") {
      return { stdout: "/var/www/data/upload-tmp\n", stderr: "" };
    }
    return { stdout: "", stderr: "" };
  };
}

const healthy = async () => ({ version: "3.6.2", taskQueueCount: 0, raw: {} });

test("runtime mount staleness ignores unrelated container bind sources", () => {
  const current = "/tmp/current-runtime";
  assert.equal(runtimeMountsAreStale(currentMounts(current) as never, current), false);
  assert.equal(runtimeMountsAreStale(staleMounts("/tmp/old-runtime") as never, current), true);
  const unrelated = [
    ...currentMounts(current),
    { Type: "bind", Source: path.join(os.homedir(), "homeassistant"), Destination: "/config", RW: true },
  ];
  assert.equal(runtimeMountsAreStale(unrelated as never, current), false);
  const photo = "/tmp/photo-folder";
  assert.equal(
    runtimeMountsAreStale([...currentMounts(current), photoMount(photo)] as never, current),
    false,
  );
  assert.equal(
    runtimeMountsAreStale([...staleMounts("/tmp/old-runtime"), photoMount(photo)] as never, current),
    true,
  );
});

test("idle NodeODM with stale mounts is recreated against the new runtime only", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const override = path.join(runtimeDir, "compose.job-bind.yaml");
    const calls: string[] = [];
    const composeUps: string[] = [];
    const runner = scriptedRunner({
      mounts: staleMounts(path.join(legacyWorkspaceRoot(os.homedir()), "runtime")),
      calls,
      composeUps,
    });
    await ensureNodeOdm(
      {},
      {
        runCommand: runner,
        skipOrbStack: true,
        skipImagePull: true,
        idleState: async () => "idle",
        waitHealthy: healthy,
        runtimeDir,
        composeFile,
        composeOverride: override,
        readlinkTmp: async () => "/var/www/data/upload-tmp",
      },
    );
    assert.equal(composeUps.length, 1);
    assert.match(composeUps[0] ?? "", /--force-recreate/);
    assert.match(composeUps[0] ?? "", /-p droneterrain/);
    assert.equal(calls.some((call) => /homeassistant|opus-local-db|compose .*down/.test(call)), false);
    assert.equal(runtimeDir.startsWith(defaultWorkspaceRoot(os.homedir())), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("stale NodeODM is recreated when every listed task is terminal", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const override = path.join(runtimeDir, "compose.job-bind.yaml");
    const composeUps: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      if (url.endsWith("/task/list")) {
        return new Response(
          JSON.stringify([
            { uuid: "11111111-1111-4111-8111-111111111111" },
            { uuid: "22222222-2222-4222-8222-222222222222" },
            { uuid: "33333333-3333-4333-8333-333333333333" },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      const codes: Record<string, number> = {
        "11111111-1111-4111-8111-111111111111": 40,
        "22222222-2222-4222-8222-222222222222": 30,
        "33333333-3333-4333-8333-333333333333": 50,
      };
      const match = /\/task\/([^/]+)\/info$/.exec(url);
      const uuid = match?.[1] ?? "";
      return new Response(JSON.stringify({ uuid, status: { code: codes[uuid] } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    await ensureNodeOdm(
      {},
      {
        runCommand: scriptedRunner({
          mounts: staleMounts(path.join(legacyWorkspaceRoot(os.homedir()), "runtime")),
          calls: [],
          composeUps,
        }),
        skipOrbStack: true,
        skipImagePull: true,
        idleState: () => readSharedNodeOdmIdleState(fetchImpl),
        waitHealthy: healthy,
        runtimeDir,
        composeFile,
        composeOverride: override,
        readlinkTmp: async () => "/var/www/data/upload-tmp",
      },
    );
    assert.equal(composeUps.length, 1);
    assert.match(composeUps[0] ?? "", /--force-recreate/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("busy NodeODM with stale mounts is not stopped or recreated", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const calls: string[] = [];
    const composeUps: string[] = [];
    await assert.rejects(
      ensureNodeOdm(
        {},
        {
          runCommand: scriptedRunner({
            mounts: staleMounts(path.join(legacyWorkspaceRoot(os.homedir()), "runtime")),
            calls,
            composeUps,
          }),
          skipOrbStack: true,
          skipImagePull: true,
          idleState: async () => "busy",
          waitHealthy: healthy,
          runtimeDir,
          composeFile,
          composeOverride: path.join(runtimeDir, "compose.job-bind.yaml"),
          readlinkTmp: async () => "/var/www/data/upload-tmp",
        },
      ),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, STALE_MOUNT_DEFERRED_MESSAGE);
        return true;
      },
    );
    assert.deepEqual(composeUps, []);
    assert.equal(calls.some((call) => /\bstop\b|\bdown\b|force-recreate/.test(call)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("unknown NodeODM idle state with stale mounts is deferred", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const composeUps: string[] = [];
    await assert.rejects(
      ensureNodeOdm(
        {},
        {
          runCommand: scriptedRunner({
            mounts: staleMounts(path.join(legacyWorkspaceRoot(os.homedir()), "runtime")),
            calls: [],
            composeUps,
          }),
          skipOrbStack: true,
          skipImagePull: true,
          idleState: async () => "unknown",
          waitHealthy: healthy,
          runtimeDir,
          composeFile,
          composeOverride: path.join(runtimeDir, "compose.job-bind.yaml"),
          readlinkTmp: async () => "/var/www/data/upload-tmp",
        },
      ),
      /previous workspace folder/,
    );
    assert.deepEqual(composeUps, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("current mounts do not recreate NodeODM when no source bind is requested", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const composeUps: string[] = [];
    await ensureNodeOdm(
      {},
      {
        runCommand: scriptedRunner({
          mounts: currentMounts(runtimeDir),
          calls: [],
          composeUps,
        }),
        skipOrbStack: true,
        skipImagePull: true,
        idleState: async () => "idle",
        waitHealthy: healthy,
        runtimeDir,
        composeFile,
        composeOverride: path.join(runtimeDir, "compose.job-bind.yaml"),
        readlinkTmp: async () => "/var/www/data/upload-tmp",
      },
    );
    assert.equal(composeUps.length, 1);
    assert.equal((composeUps[0] ?? "").includes("--force-recreate"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("current runtime plus the same read-only photo source is not force-recreated", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const sourceDir = path.join(root, "photos");
    fs.mkdirSync(sourceDir, { recursive: true });
    const override = path.join(runtimeDir, "compose.job-bind.yaml");
    writeExistingOverride(override, sourceDir);
    const composeUps: string[] = [];
    await ensureNodeOdm(
      { sourceDir },
      {
        runCommand: scriptedRunner({
          mounts: [...currentMounts(runtimeDir), photoMount(sourceDir)],
          calls: [],
          composeUps,
        }),
        skipOrbStack: true,
        skipImagePull: true,
        idleState: async () => "idle",
        waitHealthy: healthy,
        runtimeDir,
        composeFile,
        composeOverride: override,
        readlinkTmp: async () => "/var/www/data/upload-tmp",
      },
    );
    assert.equal(composeUps.length, 1);
    assert.equal((composeUps[0] ?? "").includes("--force-recreate"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("busy NodeODM keeps its existing photo override and is not composed up", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const currentSource = path.join(root, "photos-a");
    const nextSource = path.join(root, "photos-b");
    fs.mkdirSync(currentSource, { recursive: true });
    fs.mkdirSync(nextSource, { recursive: true });
    const override = path.join(runtimeDir, "compose.job-bind.yaml");
    const before = writeExistingOverride(override, currentSource);
    const composeUps: string[] = [];
    const calls: string[] = [];
    await assert.rejects(
      ensureNodeOdm(
        { sourceDir: nextSource },
        {
          runCommand: scriptedRunner({
            mounts: [...currentMounts(runtimeDir), photoMount(currentSource)],
            calls,
            composeUps,
          }),
          skipOrbStack: true,
          skipImagePull: true,
          idleState: async () => "busy",
          waitHealthy: healthy,
          runtimeDir,
          composeFile,
          composeOverride: override,
          readlinkTmp: async () => "/var/www/data/upload-tmp",
        },
      ),
      /refusing to recreate the NodeODM container/,
    );
    assert.equal(fs.readFileSync(override, "utf8"), before);
    assert.deepEqual(composeUps, []);
    assert.equal(calls.some((call) => /\bstop\b|\bdown\b|force-recreate|\bup\b/.test(call)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("unknown NodeODM idle state keeps its existing photo override and is not composed up", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const currentSource = path.join(root, "photos-a");
    fs.mkdirSync(currentSource, { recursive: true });
    const override = path.join(runtimeDir, "compose.job-bind.yaml");
    const before = writeExistingOverride(override, currentSource);
    const composeUps: string[] = [];
    await assert.rejects(
      ensureNodeOdm(
        {},
        {
          runCommand: scriptedRunner({
            mounts: [...currentMounts(runtimeDir), photoMount(currentSource)],
            calls: [],
            composeUps,
          }),
          skipOrbStack: true,
          skipImagePull: true,
          idleState: async () => "unknown",
          waitHealthy: healthy,
          runtimeDir,
          composeFile,
          composeOverride: override,
          readlinkTmp: async () => "/var/www/data/upload-tmp",
        },
      ),
      /refusing to recreate the NodeODM container/,
    );
    assert.equal(fs.readFileSync(override, "utf8"), before);
    assert.deepEqual(composeUps, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("compose override quotes a source path that contains spaces", async () => {
  const root = tempRoot();
  try {
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });
    const composeFile = path.join(root, "compose.yaml");
    fs.writeFileSync(composeFile, "name: droneterrain\n");
    const sourceDir = path.join(root, "Swann Rdg Map");
    fs.mkdirSync(sourceDir, { recursive: true });
    const override = path.join(runtimeDir, "compose.job-bind.yaml");
    const composeUps: string[] = [];
    await ensureNodeOdm(
      { sourceDir },
      {
        runCommand: scriptedRunner({
          mounts: [...currentMounts(runtimeDir), photoMount(sourceDir)],
          calls: [],
          composeUps,
        }),
        skipOrbStack: true,
        skipImagePull: true,
        idleState: async () => "idle",
        waitHealthy: healthy,
        runtimeDir,
        composeFile,
        composeOverride: override,
        readlinkTmp: async () => "/var/www/data/upload-tmp",
      },
    );
    const yaml = fs.readFileSync(override, "utf8");
    assert.match(yaml, /source: ".*Swann Rdg Map"/);
    assert.match(yaml, /target: ".*Swann Rdg Map"/);
    assert.equal(composeUps.length, 1);
    assert.equal((composeUps[0] ?? "").includes("--force-recreate"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
