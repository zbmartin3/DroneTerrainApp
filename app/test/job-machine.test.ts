import assert from "node:assert/strict";
import test from "node:test";

import { blockReasonFor, initialSnapshot, reduce } from "../electron/job-machine.ts";
import { clampPercent, stageForTask } from "../electron/progress.ts";
import { estimateLabel, estimateMinutes } from "../shared/estimate.ts";
import { readyToRun, sampleReport } from "./support.ts";

test("launch starts on the OrbStack check and the folder picker is disabled", () => {
  const state = initialSnapshot();
  assert.equal(state.phase, "checking_orbstack");
  assert.equal(state.pickerEnabled, false);
  assert.equal(state.startEnabled, false);
  assert.equal(state.preset, "fast_preview");
});

test("a passing preflight enables start and a failing one blocks it", () => {
  const ready = readyToRun(true);
  assert.equal(ready.phase, "ready");
  assert.equal(ready.startEnabled, true);
  assert.equal(ready.pickerEnabled, true);
  assert.equal(ready.blockReason, null);

  const blocked = readyToRun(false);
  assert.equal(blocked.startEnabled, false);
  assert.match(blocked.blockReason ?? "", /GPS/);
  assert.equal(reduce(blocked, { type: "job_started" }), blocked);
});

test("the photo folder cannot change while a job is running", () => {
  const running = reduce(readyToRun(true), { type: "job_started" });
  assert.equal(running.phase, "running");
  assert.equal(running.pickerEnabled, false);
  assert.equal(running.presetEnabled, false);
  assert.equal(running.cancelEnabled, true);
  const switched = reduce(running, {
    type: "preflight_ready",
    report: { ...sampleReport(true), source_dir: "/photos/other" },
  });
  assert.equal(switched, running);
  assert.equal(reduce(running, { type: "preset", preset: "high_detail" }), running);
});

test("progress, cancel, and complete follow the job", () => {
  let state = reduce(readyToRun(true), { type: "job_started" });
  state = reduce(state, { type: "progress", jobId: "job-1", progress: { stage: "Processing photos", percent: 40 } });
  assert.equal(state.jobId, "job-1");
  assert.equal(state.progress?.percent, 40);
  assert.equal(state.phase, "running");

  const canceling = reduce(state, { type: "cancel_requested" });
  assert.equal(canceling.phase, "canceling");
  assert.equal(canceling.cancelEnabled, false);
  const duringCancel = reduce(canceling, { type: "progress", jobId: "job-1", progress: { stage: "Processing photos", percent: 41 } });
  assert.equal(duringCancel.phase, "canceling");
  const canceled = reduce(duringCancel, { type: "canceled" });
  assert.equal(canceled.phase, "canceled");
  assert.equal(canceled.statusLine, "The terrain job was canceled.");
  assert.equal(canceled.startEnabled, true);
  assert.equal(reduce(canceled, { type: "completed", summary: summary() }), canceled);

  const completed = reduce(state, {
    type: "completed",
    summary: summary(),
  });
  assert.equal(completed.phase, "complete");
  assert.equal(completed.summary?.model_path, summary().model_path);
  assert.equal(completed.startEnabled, true);
});

test("retry and a missing OrbStack install return to a check", () => {
  const missing = reduce(initialSnapshot(), { type: "orbstack_missing" });
  assert.equal(missing.retryEnabled, true);
  assert.equal(missing.pickerEnabled, false);
  assert.equal(reduce(missing, { type: "retry" }).phase, "checking_orbstack");

  const failed = reduce(readyToRun(true), {
    type: "failed",
    error: { code: "container", title: "The processing engine stopped", detail: "Retry the job." },
  });
  assert.equal(failed.phase, "failed");
  assert.equal(failed.retryEnabled, true);
  assert.equal(reduce(failed, { type: "job_started" }), failed);
});

test("changing the preset keeps the chosen folder", () => {
  const ready = readyToRun(true);
  const next = reduce(ready, { type: "preset", preset: "high_detail" });
  assert.equal(next.preset, "high_detail");
  assert.equal(next.sourceDir, ready.sourceDir);
  assert.equal(next.preflight?.source_dir, ready.preflight?.source_dir);
  assert.equal(next.startEnabled, true);
  assert.equal(next.phase, "ready");
});

test("a failure keeps the footprint so retry stays with the error", () => {
  const ready = readyToRun(true);
  const failed = reduce(ready, {
    type: "failed",
    error: { code: "container", title: "The processing engine stopped", detail: "Retry the job." },
  });
  assert.equal(failed.phase, "failed");
  assert.equal(failed.retryEnabled, true);
  assert.equal(failed.preflight?.image_count, 20);
  assert.ok((failed.preflight?.footprint_points.length ?? 0) >= 2);
  assert.equal(failed.error?.detail, "Retry the job.");
});

test("cancel is ignored when no job is running", () => {
  const ready = readyToRun(true);
  assert.equal(reduce(ready, { type: "cancel_requested" }), ready);
  assert.equal(reduce(ready, { type: "canceled" }), ready);
});

test("an empty folder explains why start is blocked", () => {
  const reason = blockReasonFor({ ...sampleReport(false, 0), warnings: ["error: no .jpg or .jpeg files in source_dir."] });
  assert.match(reason ?? "", /no JPEG photos/);
});

test("stage and time labels stay in plain language", () => {
  assert.equal(stageForTask(20), "Processing photos");
  assert.equal(clampPercent(140.2), 100);
  assert.equal(clampPercent(Number.NaN), 0);
  assert.equal(estimateMinutes("fast_preview", 20), 1);
  assert.equal(estimateMinutes("high_detail", 20), 3);
  assert.equal(estimateMinutes("high_detail", 40), 6);
  assert.match(estimateLabel("fast_preview", 20), /1 minute/);
  assert.match(estimateLabel("fast_preview", null), /scales with photo count/i);
});

function summary() {
  return {
    job_id: "job-1",
    model_path: "/terrain/runtime/jobs/job-1/model.glb",
    bounds_meters: { min_xyz: [-1, -2, -3] as [number, number, number], max_xyz: [1, 2, 3] as [number, number, number] },
    gsd_cm: 5,
    processing_seconds: 52,
    preset: "fast_preview" as const,
  };
}
