import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DELETE_JOB_BUTTONS,
  DELETE_JOB_CANCEL_INDEX,
  JobDeleteError,
  deleteJobConfirmed,
  deleteSavedJob,
  isListedJobName,
  listSavedJobs,
  readSavedJob,
} from "../electron/job-library.ts";
import { isJobId } from "../shared/job-id.ts";
import { workspaceRoot } from "../electron/workspace.ts";

const id = "55555555-5555-4555-8555-555555555555";

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "m4");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "delete-"));
}

function writeJob(jobs: string, imageCount: number): void {
  const dir = path.join(jobs, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "model.glb"), "glb-bytes");
  const metadata = {
    job_id: id,
    source_dir: path.join(path.dirname(jobs), "photos"),
    preset: "fast_preview",
    crs: "EPSG:32616",
    origin_offset_xyz: [1, 2, 3],
    bounds_meters: { min_xyz: [-1, -1, -1], max_xyz: [1, 1, 1] },
    gsd_cm: 5,
    processing_seconds: 42.5,
    model_path: path.join(dir, "model.glb"),
    orthomosaic_path: null,
  };
  const metadataPath = path.join(dir, "metadata.json");
  fs.writeFileSync(metadataPath, JSON.stringify(metadata));
  fs.writeFileSync(path.join(dir, "preflight.json"), JSON.stringify({ image_count: imageCount, pass: true }));
  fs.writeFileSync(path.join(dir, "job-status.json"), JSON.stringify({ job_id: id, status: "complete" }));
  const when = new Date("2026-12-06T15:04:05.000Z");
  fs.utimesSync(metadataPath, when, when);
}

test("job history reads status, preset, date, processing time, and image count", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs, 20);
    const listed = listSavedJobs(jobs);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.status, "complete");
    assert.equal(listed[0]?.preset, "fast_preview");
    assert.equal(listed[0]?.date, "2026-12-06T15:04:05.000Z");
    assert.equal(listed[0]?.processing_seconds, 42.5);
    assert.equal(listed[0]?.image_count, 20);
    assert.equal(DELETE_JOB_BUTTONS[DELETE_JOB_CANCEL_INDEX], "Cancel");
    assert.equal(DELETE_JOB_CANCEL_INDEX, 1);
    assert.equal(deleteJobConfirmed(DELETE_JOB_CANCEL_INDEX), false);
    assert.equal(deleteJobConfirmed(0), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("delete refuses a job symlink that escapes runtime/jobs", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    const outside = path.join(root, "outside");
    fs.mkdirSync(jobs, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    const canary = path.join(outside, "keep.txt");
    fs.writeFileSync(canary, "keep");
    fs.symlinkSync(outside, path.join(jobs, id));
    assert.throws(() => deleteSavedJob(jobs, id), JobDeleteError);
    assert.equal(fs.readFileSync(canary, "utf8"), "keep");
    assert.equal(fs.lstatSync(path.join(jobs, id)).isSymbolicLink(), true);
    assert.equal(fs.existsSync(outside), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("delete unlinks a photo symlink and leaves the photo and its link count", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs, 3);
    const photo = path.join(root, "DJI_0001.JPG");
    fs.writeFileSync(photo, "jpeg-bytes");
    const before = fs.statSync(photo);
    assert.equal(before.nlink, 1);
    fs.symlinkSync(photo, path.join(jobs, id, "DJI_0001.JPG"));
    deleteSavedJob(jobs, id);
    assert.equal(fs.existsSync(path.join(jobs, id)), false);
    assert.equal(fs.readFileSync(photo, "utf8"), "jpeg-bytes");
    assert.equal(fs.statSync(photo).nlink, 1);
    assert.equal(fs.statSync(photo).ino, before.ino);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a hard link refuses the delete and leaves the rest of the job", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    writeJob(jobs, 4);
    const nested = path.join(jobs, id, "images");
    fs.mkdirSync(nested);
    const original = path.join(nested, "note.txt");
    fs.writeFileSync(original, "keep-me");
    fs.linkSync(original, path.join(jobs, id, "zz.bin"));
    assert.equal(fs.statSync(original).nlink, 2);
    assert.throws(() => deleteSavedJob(jobs, id), JobDeleteError);
    assert.equal(fs.readFileSync(path.join(jobs, id, "model.glb"), "utf8"), "glb-bytes");
    assert.equal(fs.existsSync(path.join(jobs, id, "metadata.json")), true);
    assert.equal(fs.readFileSync(original, "utf8"), "keep-me");
    assert.equal(fs.readFileSync(path.join(jobs, id, "zz.bin"), "utf8"), "keep-me");
    assert.equal(fs.statSync(original).nlink, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a case variant does not open or delete the stored job", () => {
  const lower = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const upper = lower.toUpperCase();
  assert.equal(isJobId(lower), true);
  assert.equal(isJobId(upper), false);
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    const dir = path.join(jobs, lower);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "model.glb"), "glb-bytes");
    fs.writeFileSync(
      path.join(dir, "metadata.json"),
      JSON.stringify({
        job_id: lower,
        source_dir: path.join(root, "photos"),
        preset: "fast_preview",
        crs: "EPSG:32616",
        origin_offset_xyz: [1, 2, 3],
        bounds_meters: { min_xyz: [-1, -1, -1], max_xyz: [1, 1, 1] },
        gsd_cm: 5,
        processing_seconds: 1,
        model_path: path.join(dir, "model.glb"),
        orthomosaic_path: null,
      }),
    );
    assert.equal(isListedJobName(jobs, lower), true);
    assert.equal(isListedJobName(jobs, upper), false);
    assert.throws(() => readSavedJob(jobs, upper), /could not be opened/);
    assert.throws(() => deleteSavedJob(jobs, upper), JobDeleteError);
    assert.equal(fs.readFileSync(path.join(dir, "model.glb"), "utf8"), "glb-bytes");
    assert.equal(readSavedJob(jobs, lower).job_id, lower);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
