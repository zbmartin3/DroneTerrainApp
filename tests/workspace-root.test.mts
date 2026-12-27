import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  COMPOSE_FILE,
  COMPOSE_PROJECT_NAME,
  resolveWorkspaceRoot,
} from "../pipeline/src/paths.ts";

test("pipeline workspace root: unset, empty, and absolute values", () => {
  assert.equal(resolveWorkspaceRoot(undefined, "/home/pilot"), path.join("/home/pilot", "Documents", "AI Projects", "DroneTerrainApp"));
  assert.equal(resolveWorkspaceRoot("", "/home/pilot"), path.join("/home/pilot", "Documents", "AI Projects", "DroneTerrainApp"));
  assert.equal(resolveWorkspaceRoot("   ", "/home/pilot"), path.join("/home/pilot", "Documents", "AI Projects", "DroneTerrainApp"));
  assert.equal(resolveWorkspaceRoot("/tmp/drone-work", "/home/pilot"), "/tmp/drone-work");
  assert.equal(
    resolveWorkspaceRoot(process.env.DRONE_TERRAIN_WORKSPACE_ROOT, os.homedir()),
    resolveWorkspaceRoot(process.env.DRONE_TERRAIN_WORKSPACE_ROOT, os.homedir()),
  );
});

test("pipeline workspace root rejects a non-empty relative value", () => {
  assert.throws(
    () => resolveWorkspaceRoot("runtime", "/home/pilot"),
    /DRONE_TERRAIN_WORKSPACE_ROOT must be an absolute path/,
  );
  assert.throws(
    () => resolveWorkspaceRoot("./relative-root", "/home/pilot"),
    /relative values are rejected/,
  );
  assert.throws(
    () => resolveWorkspaceRoot("Documents/DroneTerrainApp", "/home/pilot"),
    /must be an absolute path/,
  );
});

test("pipeline default workspace root includes the space in AI Projects", () => {
  const resolved = resolveWorkspaceRoot(undefined, "/home/pilot");
  assert.equal(resolved.includes("AI Projects"), true);
  assert.equal(resolved.includes("/Documents/DroneTerrainApp"), false);
});

test("compose.yaml and lifecycle share the fixed Compose project name", () => {
  const yaml = fs.readFileSync(COMPOSE_FILE, "utf8");
  assert.match(yaml, new RegExp(`^name:\\s*${COMPOSE_PROJECT_NAME}\\s*$`, "m"));
  const lifecycle = fs.readFileSync(path.join(path.dirname(COMPOSE_FILE), "src", "lifecycle.ts"), "utf8");
  const composeCalls = lifecycle.match(/"compose"/g) ?? [];
  const projectFlags = lifecycle.match(/"-p", COMPOSE_PROJECT_NAME/g) ?? [];
  assert.ok(composeCalls.length >= 3, "lifecycle should invoke docker compose");
  assert.equal(projectFlags.length, composeCalls.length, "every compose call must pass -p COMPOSE_PROJECT_NAME");
});
