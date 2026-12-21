import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { loadDesignOverlay, saveDesignOverlay } from "../electron/design-overlay-io.ts";
import { deleteSavedJob, listSavedJobs } from "../electron/job-library.ts";
import { workspaceRoot } from "../electron/workspace.ts";
import { DESIGN_OVERLAY_FILENAME, type DesignOverlay } from "../shared/design-overlay.ts";

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "post-v1", "design-object-placement");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "scratch-"));
}

function writeJob(jobs: string): { model: string; metadata: string } {
  const dir = path.join(jobs, id);
  fs.mkdirSync(dir, { recursive: true });
  const model = path.join(dir, "model.glb");
  const metadata = path.join(dir, "metadata.json");
  fs.writeFileSync(model, "glb-bytes-measured");
  fs.writeFileSync(
    metadata,
    JSON.stringify({
      job_id: id,
      source_dir: path.join(path.dirname(jobs), "photos"),
      preset: "fast_preview",
      crs: "EPSG:32616",
      origin_offset_xyz: [1, 2, 3],
      bounds_meters: { min_xyz: [-1, -1, -1], max_xyz: [1, 1, 1] },
      gsd_cm: 5,
      processing_seconds: 12,
      model_path: model,
      orthomosaic_path: null,
    }),
  );
  return { model, metadata };
}

function sha256(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function sampleOverlay(): DesignOverlay {
  return {
    version: 1,
    job_id: id,
    objects: [
      { id: "11111111-1111-4111-8111-111111111111", kind: "firepit", x: 1.25, y: 0.4, z: -2, rotation_y: 0.3, scale: 1 },
      { id: "22222222-2222-4222-8222-222222222222", kind: "plant", x: -0.5, y: 0.2, z: 1.1, rotation_y: 1.2, scale: 1.4 },
    ],
  };
}

test("saving and loading an overlay leaves the measured model hashes unchanged", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    const files = writeJob(jobs);
    const beforeModel = sha256(files.model);
    const beforeMeta = sha256(files.metadata);
    const beforeModelStat = fs.statSync(files.model);
    const beforeMetaStat = fs.statSync(files.metadata);
    const saved = saveDesignOverlay(jobs, id, sampleOverlay());
    const loaded = loadDesignOverlay(jobs, id);
    assert.equal(loaded.warning, null);
    assert.deepEqual(loaded.overlay, saved);
    assert.equal(sha256(files.model), beforeModel);
    assert.equal(sha256(files.metadata), beforeMeta);
    assert.equal(fs.statSync(files.model).mtimeMs, beforeModelStat.mtimeMs);
    assert.equal(fs.statSync(files.metadata).mtimeMs, beforeMetaStat.mtimeMs);
    assert.equal(fs.existsSync(path.join(jobs, id, DESIGN_OVERLAY_FILENAME)), true);
    const listed = listSavedJobs(jobs);
    assert.deepEqual(listed.map((job) => job.job_id), [id]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a corrupt overlay is reported and treated as empty", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs);
    fs.writeFileSync(path.join(jobs, id, DESIGN_OVERLAY_FILENAME), "{not-json");
    const loaded = loadDesignOverlay(jobs, id);
    assert.equal(loaded.overlay.objects.length, 0);
    assert.match(loaded.warning ?? "", /could not be read/);
    fs.writeFileSync(path.join(jobs, id, DESIGN_OVERLAY_FILENAME), JSON.stringify({ version: 1, job_id: id, objects: [{ kind: "firepit" }] }));
    const invalid = loadDesignOverlay(jobs, id);
    assert.equal(invalid.overlay.objects.length, 0);
    assert.equal(typeof invalid.warning, "string");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an overlay file at the jobs root is not listed as a job, and delete removes the overlay", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs);
    saveDesignOverlay(jobs, id, sampleOverlay());
    fs.writeFileSync(path.join(jobs, DESIGN_OVERLAY_FILENAME), "{}");
    fs.writeFileSync(path.join(jobs, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"), "{}");
    assert.deepEqual(listSavedJobs(jobs).map((job) => job.job_id), [id]);
    deleteSavedJob(jobs, id);
    assert.equal(fs.existsSync(path.join(jobs, id)), false);
    assert.equal(fs.existsSync(path.join(jobs, DESIGN_OVERLAY_FILENAME)), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("save refuses a dangling design-overlay.json symlink and leaves it unchanged", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs);
    const overlayPath = path.join(jobs, id, DESIGN_OVERLAY_FILENAME);
    const missingTarget = path.join(jobs, id, "missing-overlay-target.json");
    fs.symlinkSync(missingTarget, overlayPath);
    const before = fs.lstatSync(overlayPath);
    assert.equal(before.isSymbolicLink(), true);
    assert.equal(fs.existsSync(overlayPath), false);
    assert.equal(fs.readlinkSync(overlayPath), missingTarget);
    assert.throws(() => saveDesignOverlay(jobs, id, sampleOverlay()), /could not be saved/);
    const after = fs.lstatSync(overlayPath);
    assert.equal(after.isSymbolicLink(), true);
    assert.equal(fs.readlinkSync(overlayPath), missingTarget);
    assert.equal(fs.existsSync(missingTarget), false);
    const loaded = loadDesignOverlay(jobs, id);
    assert.equal(loaded.overlay.objects.length, 0);
    assert.match(loaded.warning ?? "", /could not be read/);
    assert.equal(fs.lstatSync(overlayPath).isSymbolicLink(), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("save refuses a job id that is not an exact listed name", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs);
    assert.throws(() => saveDesignOverlay(jobs, id.toUpperCase(), sampleOverlay()), /saved model|Choose/);
    assert.throws(() => saveDesignOverlay(jobs, "../" + id, sampleOverlay()));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
