import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { resolveWorkspaceRoot, workspaceRoot } from "../electron/workspace.ts";

const homeNeedle = `/${"Users"}/`;

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...sourceFiles(full));
      continue;
    }
    if (/\.(ts|tsx|js|cjs|mjs|css|html)$/.test(entry.name)) found.push(full);
  }
  return found;
}

test("the workspace root follows the environment, then the home Documents folder", () => {
  assert.equal(resolveWorkspaceRoot(undefined, "/home/pilot"), path.join("/home/pilot", "Documents", "AI Projects", "DroneTerrainApp"));
  assert.equal(resolveWorkspaceRoot("", "/home/pilot"), path.join("/home/pilot", "Documents", "AI Projects", "DroneTerrainApp"));
  assert.equal(resolveWorkspaceRoot("   ", "/home/pilot"), path.join("/home/pilot", "Documents", "AI Projects", "DroneTerrainApp"));
  assert.equal(resolveWorkspaceRoot("/tmp/drone-work", "/home/pilot"), "/tmp/drone-work");
  assert.equal(workspaceRoot(), resolveWorkspaceRoot(process.env.DRONE_TERRAIN_WORKSPACE_ROOT, os.homedir()));
});

test("a relative DRONE_TERRAIN_WORKSPACE_ROOT is rejected", () => {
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

test("app source has no absolute home path", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const hits = sourceFiles(root).flatMap((file) => {
    const text = fs.readFileSync(file, "utf8");
    return text.includes(homeNeedle) ? [path.relative(root, file)] : [];
  });
  assert.deepEqual(hits, []);
});
