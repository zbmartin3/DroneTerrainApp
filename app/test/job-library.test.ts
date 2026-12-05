import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { listSavedJobs, readSavedJob } from "../electron/job-library.ts";
import { workspaceRoot } from "../electron/workspace.ts";

const id = "11111111-1111-4111-8111-111111111111";
const older = "22222222-2222-4222-8222-222222222222";

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "m3");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "jobs-"));
}

function writeJob(jobs: string, jobId: string, ortho: string | null): void {
  const dir = path.join(jobs, jobId);
  fs.mkdirSync(dir, { recursive: true });
  const model = path.join(dir, "model.glb");
  fs.writeFileSync(model, "glb-bytes");
  const metadata = {
    job_id: jobId,
    source_dir: "/Users/zmartin/Documents/DroneTerrainApp/fixtures/dev_sample",
    preset: "fast_preview",
    crs: "EPSG:32616",
    origin_offset_xyz: [500000, 3800000, 120.5],
    bounds_meters: { min_xyz: [-4, -2, -3], max_xyz: [4, 2, 3] },
    gsd_cm: 5,
    processing_seconds: 51,
    model_path: model,
    orthomosaic_path: ortho,
  };
  fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify(metadata));
}

test("saved jobs are listed newest first and keep origin and bounds", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs, older, null);
    writeJob(jobs, id, path.join(jobs, id, "orthomosaic.tif"));
    fs.writeFileSync(path.join(jobs, id, "orthomosaic.tif"), "tif");
    const past = new Date("2026-01-01T00:00:00Z");
    fs.utimesSync(path.join(jobs, older, "model.glb"), past, past);
    const listed = listSavedJobs(jobs);
    assert.deepEqual(listed.map((job) => job.job_id), [id, older]);
    assert.equal(listed[0]?.has_orthomosaic, true);
    assert.equal(listed[1]?.has_orthomosaic, false);
    const opened = readSavedJob(jobs, id);
    assert.deepEqual(opened.origin_offset_xyz, [500000, 3800000, 120.5]);
    assert.deepEqual(opened.bounds_meters.min_xyz, [-4, -2, -3]);
    assert.equal(opened.byte_size, Buffer.byteLength("glb-bytes"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a model symlink that leaves the job directory is not a saved model", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs, id, null);
    const outside = path.join(root, "escaped.glb");
    fs.writeFileSync(outside, "escaped");
    fs.rmSync(path.join(jobs, id, "model.glb"));
    fs.symlinkSync(outside, path.join(jobs, id, "model.glb"));
    assert.deepEqual(listSavedJobs(jobs), []);
    assert.throws(() => readSavedJob(jobs, id), /could not be opened/);
    fs.mkdirSync(path.join(jobs, "not-a-uuid"));
    fs.writeFileSync(path.join(jobs, "not-a-uuid", "metadata.json"), "{}");
    assert.equal(listSavedJobs(jobs).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
