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

type ListedTask = { readonly code: number } | "missing" | "fail" | "unrecognized";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** NodeODM 3.6.2 shapes: /task/list is [{ uuid }], status comes from /task/:uuid/info. */
function nodeOdm362Fetch(tasks: Readonly<Record<string, ListedTask>>): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    if (url.endsWith("/task/list")) {
      return jsonResponse(Object.keys(tasks).map((uuid) => ({ uuid })));
    }
    const match = /\/task\/([^/]+)\/info$/.exec(url);
    if (match === null) throw new Error(`unexpected NodeODM URL ${url}`);
    const uuid = decodeURIComponent(match[1] ?? "");
    const task = tasks[uuid];
    if (task === undefined || task === "missing") return jsonResponse({ error: `${uuid} not found` });
    if (task === "fail") throw new Error(`info lookup failed for ${uuid}`);
    if (task === "unrecognized") return jsonResponse({ uuid, status: { code: 99 } });
    return jsonResponse({
      uuid,
      name: "m1-fast_preview",
      status: { code: task.code },
      progress: task.code === 40 ? 100 : 12,
    });
  }) as typeof fetch;
}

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

test("quit leaves NodeODM running while this instance is preparing its own job", async () => {
  let downCalls = 0;
  const result = await downNodeOdmIfSafe({
    localJobActive: () => true,
    otherInstanceRunning: async () => false,
    idleState: async () => "idle",
    down: async () => {
      downCalls += 1;
    },
  });
  assert.equal(result, "left-running");
  assert.equal(downCalls, 0);
});

test("NodeODM 3.6.2 completed, failed, and canceled tasks are idle", async () => {
  for (const code of [30, 40, 50]) {
    const state = await readSharedNodeOdmIdleState(
      nodeOdm362Fetch({ "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb": { code } }),
    );
    assert.equal(state, "idle");
  }
});

test("NodeODM 3.6.2 queued and running tasks are busy", async () => {
  const queued = await readSharedNodeOdmIdleState(
    nodeOdm362Fetch({ "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa": { code: 10 } }),
  );
  const running = await readSharedNodeOdmIdleState(
    nodeOdm362Fetch({ "5febfec7-7ba1-4159-a4f2-49d0bc2d3a74": { code: 20 } }),
  );
  assert.equal(queued, "busy");
  assert.equal(running, "busy");
});

test("NodeODM 3.6.2 info lookup failure or unrecognized status is unknown", async () => {
  const failed = await readSharedNodeOdmIdleState(
    nodeOdm362Fetch({ "cccccccc-cccc-4ccc-8ccc-cccccccccccc": "fail" }),
  );
  const unrecognized = await readSharedNodeOdmIdleState(
    nodeOdm362Fetch({ "dddddddd-dddd-4ddd-8ddd-dddddddddddd": "unrecognized" }),
  );
  const unreachable = await readSharedNodeOdmIdleState(async () => {
    throw new Error("connect ECONNREFUSED");
  });
  assert.equal(failed, "unknown");
  assert.equal(unrecognized, "unknown");
  assert.equal(unreachable, "unknown");
});

test("a task that disappears between list and info does not keep NodeODM busy", async () => {
  const state = await readSharedNodeOdmIdleState(
    nodeOdm362Fetch({
      "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee": "missing",
      "ffffffff-ffff-4fff-8fff-ffffffffffff": { code: 40 },
    }),
  );
  assert.equal(state, "idle");
});

test("completed NodeODM 3.6.2 tasks allow idle removal", async () => {
  let downCalls = 0;
  const liveIdle = await readSharedNodeOdmIdleState(
    nodeOdm362Fetch({
      "11111111-1111-4111-8111-111111111111": { code: 40 },
      "22222222-2222-4222-8222-222222222222": { code: 30 },
      "33333333-3333-4333-8333-333333333333": { code: 50 },
    }),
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
});

test("queued or running NodeODM 3.6.2 tasks prevent removal", async () => {
  let downCalls = 0;
  const liveBusy = await readSharedNodeOdmIdleState(
    nodeOdm362Fetch({
      "44444444-4444-4444-8444-444444444444": { code: 40 },
      "55555555-5555-4555-8555-555555555555": { code: 20 },
    }),
  );
  const result = await downNodeOdmIfSafe({
    otherInstanceRunning: async () => false,
    idleState: async () => liveBusy,
    down: async () => {
      downCalls += 1;
    },
  });
  assert.equal(liveBusy, "busy");
  assert.equal(result, "left-running");
  assert.equal(downCalls, 0);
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
    const liveIdle = await readSharedNodeOdmIdleState(nodeOdm362Fetch({}));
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
