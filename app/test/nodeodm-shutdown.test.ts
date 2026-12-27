import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { createQuitGate } from "../electron/nodeodm-quit.ts";
import { workspaceRoot } from "../electron/workspace.ts";
import {
  downNodeOdmIfSafe,
  processListHasOtherAppInstance,
  readSharedNodeOdmIdleState,
} from "../../pipeline/src/lifecycle.ts";

test("quit removes NodeODM only when the live task list is idle", async () => {
  let downCalls = 0;
  const removed = await downNodeOdmIfSafe({
    otherInstanceRunning: async () => false,
    idleState: async () => "idle",
    down: async () => {
      downCalls += 1;
    },
  });
  assert.equal(removed, "removed");
  assert.equal(downCalls, 1);
});

test("quit leaves NodeODM running when a shared task is queued or running", async () => {
  let downCalls = 0;
  const result = await downNodeOdmIfSafe({
    otherInstanceRunning: async () => false,
    idleState: async () => "busy",
    down: async () => {
      downCalls += 1;
    },
  });
  assert.equal(result, "left-running");
  assert.equal(downCalls, 0);
});

test("quit leaves NodeODM running when the live task state is unknown", async () => {
  let downCalls = 0;
  const result = await downNodeOdmIfSafe({
    otherInstanceRunning: async () => false,
    idleState: async () => "unknown",
    down: async () => {
      downCalls += 1;
    },
  });
  assert.equal(result, "left-running");
  assert.equal(downCalls, 0);
});

test("quit leaves NodeODM running when another app instance is open", async () => {
  let downCalls = 0;
  const result = await downNodeOdmIfSafe({
    otherInstanceRunning: async () => true,
    idleState: async () => "idle",
    down: async () => {
      downCalls += 1;
    },
  });
  assert.equal(result, "left-running");
  assert.equal(downCalls, 0);
});

test("live task list treats submitting and running tasks as busy", async () => {
  const busy = await readSharedNodeOdmIdleState(async () =>
    new Response(JSON.stringify([{ uuid: "5febfec7-7ba1-4159-a4f2-49d0bc2d3a74", status: { code: 20 } }]), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  const submitting = await readSharedNodeOdmIdleState(async () =>
    new Response(JSON.stringify([{ uuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  const idle = await readSharedNodeOdmIdleState(async () =>
    new Response(JSON.stringify([{ uuid: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: { code: 40 } }]), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  const unknown = await readSharedNodeOdmIdleState(async () => {
    throw new Error("connect ECONNREFUSED");
  });
  assert.equal(busy, "busy");
  assert.equal(submitting, "busy");
  assert.equal(idle, "idle");
  assert.equal(unknown, "unknown");
});

test("a stale workspace tasks.json does not decide shared NodeODM shutdown", async () => {
  const root = path.join(workspaceRoot(), "logs", "m4", "stale-tasks");
  fs.mkdirSync(root, { recursive: true });
  const stale = path.join(root, "tasks.json");
  fs.writeFileSync(
    stale,
    JSON.stringify([{ uuid: "5febfec7-7ba1-4159-a4f2-49d0bc2d3a74", status: { code: 20 } }]),
  );
  try {
    let downCalls = 0;
    const liveIdle = await readSharedNodeOdmIdleState(async () =>
      new Response(JSON.stringify([]), { status: 200, headers: { "content-type": "application/json" } }),
    );
    const result = await downNodeOdmIfSafe({
      otherInstanceRunning: async () => false,
      idleState: async () => liveIdle,
      down: async () => {
        downCalls += 1;
      },
    });
    assert.equal(liveIdle, "idle");
    assert.equal(result, "removed");
    assert.equal(downCalls, 1);
    assert.match(fs.readFileSync(stale, "utf8"), /"code":20/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("another DroneTerrain main process is detected and helpers are ignored", () => {
  const self = 100;
  assert.equal(
    processListHasOtherAppInstance(
      [
        "100 /path/Electron /repo/app/electron/bootstrap.cjs",
        "101 /path/Electron Helper --type=renderer",
      ],
      self,
    ),
    false,
  );
  assert.equal(
    processListHasOtherAppInstance(
      ["200 /Applications/DroneTerrainApp.app/Contents/MacOS/DroneTerrainApp"],
      self,
    ),
    true,
  );
  assert.equal(
    processListHasOtherAppInstance(
      ["201 /path/Electron /other/app/electron/bootstrap.cjs"],
      self,
    ),
    true,
  );
});

test("quit waits for the safety check and ignores a second quit", async () => {
  let exits = 0;
  let shutdowns = 0;
  const gate = createQuitGate({
    viewerOnly: false,
    shutdown: async () => {
      shutdowns += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
    exit: () => {
      exits += 1;
    },
    timeoutMs: 1_000,
  });
  const first = gate.begin();
  const second = gate.begin();
  await Promise.all([first, second]);
  assert.equal(gate.started(), true);
  assert.equal(shutdowns, 1);
  assert.equal(exits, 1);
});

test("quit exits after the safety timeout without hanging", async () => {
  let exits = 0;
  const gate = createQuitGate({
    viewerOnly: false,
    shutdown: () => new Promise(() => undefined),
    exit: () => {
      exits += 1;
    },
    timeoutMs: 30,
  });
  void gate.begin();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(exits, 1);
});
