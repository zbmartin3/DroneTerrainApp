import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { readEngineStatus } from "../electron/engine-status.ts";
import { appDataDir } from "../electron/workspace.ts";

test("the app profile stays inside the workspace runtime directory", () => {
  const root = "/Users/zmartin/Documents/DroneTerrainApp";
  const data = appDataDir(root);
  assert.equal(data, path.join(root, "runtime", "app-data"));
  assert.equal(data.includes("/Library/"), false);
});

test("engine status is a sentence and does not start anything", () => {
  const status = readEngineStatus();
  assert.match(status.label, /OrbStack/);
  assert.ok(status.orb === "running" || status.orb === "stopped" || status.orb === "unknown");
  assert.ok(
    status.container === "running" ||
      status.container === "exited" ||
      status.container === "missing" ||
      status.container === "unknown",
  );
});
