import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { startupWorkspaceFailure } from "../electron/startup-workspace.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("startup accepts an unset, empty, or absolute workspace root", () => {
  assert.equal(startupWorkspaceFailure(undefined, "/home/pilot"), null);
  assert.equal(startupWorkspaceFailure("", "/home/pilot"), null);
  assert.equal(startupWorkspaceFailure("   ", "/home/pilot"), null);
  assert.equal(startupWorkspaceFailure("/tmp/drone-work", "/home/pilot"), null);
});

test("startup reports the absolute-path error for a relative workspace root", () => {
  const message = startupWorkspaceFailure("runtime", "/home/pilot");
  assert.ok(message);
  assert.match(message, /DRONE_TERRAIN_WORKSPACE_ROOT must be an absolute path/);
  assert.match(message, /relative values are rejected/);
  assert.match(message, /"runtime"/);
});

test("the packaged entry checks the workspace before loading the pipeline", () => {
  const startup = fs.readFileSync(path.join(repoRoot, "app/electron/startup.ts"), "utf8");
  const bundle = fs.readFileSync(path.join(repoRoot, "app/scripts/bundle.ts"), "utf8");
  const bootstrap = fs.readFileSync(path.join(repoRoot, "app/electron/bootstrap.cjs"), "utf8");
  assert.match(startup, /console\.error\(failure\)/);
  assert.match(startup, /process\.exit\(1\)/);
  assert.match(bundle, /app-main\.mjs/);
  assert.match(bundle, /startup\.ts/);
  assert.match(bootstrap, /must be an absolute path/);
  assert.match(bootstrap, /main\.ts/);
});

test("a relative workspace root exits non-zero and writes the error to stderr", async () => {
  const child = spawn(process.execPath, ["--import", "tsx", path.join(repoRoot, "app/electron/startup.ts")], {
    cwd: repoRoot,
    env: {
      ...process.env,
      DRONE_TERRAIN_WORKSPACE_ROOT: "relative-root",
      DRONE_TERRAIN_HEADLESS: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  let stdout = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`startup hung; stdout=${stdout} stderr=${stderr}`));
    }, 8000);
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
  assert.equal(result.signal, null);
  assert.notEqual(result.code, 0);
  assert.match(stderr, /DRONE_TERRAIN_WORKSPACE_ROOT must be an absolute path/);
  assert.equal(stdout.includes("m2-window-loaded"), false);
});
