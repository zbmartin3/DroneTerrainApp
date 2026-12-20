import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { resolveTerrainModel } from "../electron/terrain-files.ts";
import { workspaceRoot } from "../electron/workspace.ts";

const id = "161249e0-cc11-40b9-9541-13a1976becec";

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "m3");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "terrain-url-"));
}

test("a job model url resolves inside that job directory", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    const job = path.join(jobs, id);
    fs.mkdirSync(job, { recursive: true });
    fs.writeFileSync(path.join(job, "model.glb"), "glb");
    const resolved = resolveTerrainModel(jobs, `terrain://jobs/${id}/model.glb`);
    assert.equal(resolved.ok, true);
    if (resolved.ok) assert.equal(resolved.file, fs.realpathSync(path.join(job, "model.glb")));
    assert.equal(resolveTerrainModel(jobs, `terrain://jobs/${id.toUpperCase()}/model.glb`).ok, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("traversal, the wrong file, and a symlink out of the job are rejected", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    const job = path.join(jobs, id);
    fs.mkdirSync(job, { recursive: true });
    const outside = path.join(root, "outside.bin");
    fs.writeFileSync(outside, "nope");
    fs.symlinkSync(outside, path.join(job, "model.glb"));
    assert.equal(resolveTerrainModel(jobs, `terrain://jobs/${id}/model.glb`).ok, false);
    assert.equal(resolveTerrainModel(jobs, `terrain://jobs/${id}/orthomosaic.tif`).ok, false);
    assert.equal(resolveTerrainModel(jobs, "terrain://jobs/../secrets/model.glb").ok, false);
    assert.equal(resolveTerrainModel(jobs, `terrain://jobs/${id}/..%2f..%2fmodel.glb`).ok, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a job folder symlinked outside runtime/jobs is rejected", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    const outside = path.join(root, "outside-job");
    fs.mkdirSync(jobs, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "model.glb"), "secret");
    fs.symlinkSync(outside, path.join(jobs, id));
    const resolved = resolveTerrainModel(jobs, `terrain://jobs/${id}/model.glb`);
    assert.equal(resolved.ok, false);
    if (!resolved.ok) assert.equal(resolved.status, 404);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
