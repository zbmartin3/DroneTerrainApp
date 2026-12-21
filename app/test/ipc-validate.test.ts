import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { reduce } from "../electron/job-machine.ts";
import { validateChosenDirectory, validateIpc } from "../electron/ipc-validate.ts";
import { IPC } from "../shared/channels.ts";
import { isJobId } from "../shared/job-id.ts";
import { workspaceRoot } from "../electron/workspace.ts";
import { readyToRun } from "./support.ts";

test("preset input accepts only the two pipeline presets", () => {
  const ready = readyToRun(true);
  assert.equal(validateIpc(IPC.setPreset, "fast_preview", ready).ok, true);
  assert.equal(validateIpc(IPC.setPreset, "high_detail", ready).ok, true);
  const unknown = validateIpc(IPC.setPreset, "ultra", ready);
  assert.equal(unknown.ok, false);
  const objectPayload = validateIpc(IPC.setPreset, { preset: "fast_preview" }, ready);
  assert.equal(objectPayload.ok, false);
});

test("the renderer cannot send a folder path", () => {
  const ready = readyToRun(true);
  const sent = validateIpc(IPC.pickFolder, "/photos/flight", ready);
  assert.equal(sent.ok, false);
  assert.match(sent.ok ? "" : sent.message, /does not accept/);
  assert.equal(validateIpc(IPC.startJob, undefined, ready).ok, true);
  assert.equal(validateIpc(IPC.startJob, { sourceDir: "/photos/flight" }, ready).ok, false);
});

test("start is refused when preflight did not pass", () => {
  const blocked = readyToRun(false);
  const decision = validateIpc(IPC.startJob, undefined, blocked);
  assert.equal(decision.ok, false);
  assert.match(decision.ok ? "" : decision.message, /GPS/);
});

test("a running job rejects a folder change, a preset change, and a second start", () => {
  const running = reduce(readyToRun(true), { type: "job_started" });
  const folder = validateIpc(IPC.pickFolder, undefined, running);
  assert.equal(folder.ok, false);
  assert.match(folder.ok ? "" : folder.message, /cannot be changed/);
  assert.equal(validateIpc(IPC.setPreset, "high_detail", running).ok, false);
  assert.equal(validateIpc(IPC.startJob, undefined, running).ok, false);
  assert.equal(validateIpc(IPC.cancelJob, undefined, running).ok, true);
  assert.equal(validateIpc(IPC.cancelJob, undefined, readyToRun(true)).ok, false);
});

test("saved models accept only a job id and only when browsing", () => {
  const ready = readyToRun(true);
  const id = "161249e0-cc11-40b9-9541-13a1976becec";
  assert.equal(isJobId(id), true);
  assert.equal(validateIpc(IPC.listJobs, undefined, ready).ok, true);
  assert.equal(validateIpc(IPC.listJobs, id, ready).ok, false);
  assert.equal(validateIpc(IPC.getState, undefined, ready).ok, true);
  assert.equal(validateIpc(IPC.getState, { extra: true }, ready).ok, false);
  assert.equal(validateIpc(IPC.engineStatus, undefined, ready).ok, true);
  assert.equal(validateIpc(IPC.engineStatus, "start", ready).ok, false);
  const opened = validateIpc(IPC.readJob, id, ready);
  assert.equal(opened.ok, true);
  if (opened.ok) assert.equal(opened.jobId, id);
  const exported = validateIpc(IPC.exportJob, id, ready);
  assert.equal(exported.ok, true);
  if (exported.ok) assert.equal(exported.jobId, id);
  assert.equal(validateIpc(IPC.exportJob, id, reduce(ready, { type: "job_started" })).ok, false);
  assert.equal(validateIpc(IPC.readJob, "../jobs", ready).ok, false);
  assert.equal(validateIpc(IPC.readJob, { jobId: id }, ready).ok, false);
  const running = reduce(ready, { type: "job_started" });
  assert.equal(validateIpc(IPC.listJobs, undefined, running).ok, false);
  assert.equal(validateIpc(IPC.readJob, id, running).ok, false);
  const deleted = validateIpc(IPC.deleteJob, id, ready);
  assert.equal(deleted.ok, true);
  if (deleted.ok) assert.equal(deleted.jobId, id);
  assert.equal(validateIpc(IPC.deleteJob, id, running).ok, false);
  assert.equal(validateIpc(IPC.readJob, id.toUpperCase(), ready).ok, false);
  assert.equal(validateIpc(IPC.deleteJob, id.toUpperCase(), ready).ok, false);
  assert.equal(validateIpc(IPC.exportJob, id.toUpperCase(), ready).ok, false);
  assert.equal(validateIpc(IPC.logMemory, "high_detail", ready).ok, true);
  assert.equal(validateIpc(IPC.logMemory, "fast_preview", ready).ok, true);
  assert.equal(validateIpc(IPC.logMemory, "ultra", ready).ok, false);
  assert.equal(validateIpc(IPC.logMemory, "high_detail", running).ok, false);
  assert.equal(validateIpc(IPC.loadDesignOverlay, id, ready).ok, true);
  assert.equal(validateIpc(IPC.loadDesignOverlay, id.toUpperCase(), ready).ok, false);
  assert.equal(validateIpc(IPC.loadDesignOverlay, id, running).ok, false);
  const saved = validateIpc(IPC.saveDesignOverlay, { jobId: id, overlay: { version: 1 } }, ready);
  assert.equal(saved.ok, true);
  if (saved.ok) assert.equal(saved.jobId, id);
  assert.equal(validateIpc(IPC.saveDesignOverlay, id, ready).ok, false);
  assert.equal(validateIpc(IPC.saveDesignOverlay, { jobId: id, overlay: {} }, running).ok, false);
  assert.equal(validateIpc(IPC.saveDesignOverlay, { jobId: "../jobs", overlay: {} }, ready).ok, false);
});

test("unknown channels are rejected", () => {
  const decision = validateIpc("drone:exec", undefined, readyToRun(true));
  assert.equal(decision.ok, false);
});

test("a chosen folder must be an existing directory", () => {
  const root = workspaceRoot();
  const directory = validateChosenDirectory(root);
  assert.equal(directory.ok, true);
  if (directory.ok) assert.equal(directory.path, path.resolve(root));

  const file = validateChosenDirectory(path.join(root, "repo", "package.json"));
  assert.equal(file.ok, false);
  assert.match(file.ok ? "" : file.message, /folder/);

  const missing = validateChosenDirectory(path.join(root, "logs", "m2", "does-not-exist-m2"));
  assert.equal(missing.ok, false);
  assert.match(missing.ok ? "" : missing.message, /can't be read/);

  const relative = validateChosenDirectory("fixtures/dev_sample");
  assert.equal(relative.ok, false);
  assert.equal(validateChosenDirectory("has\0null").ok, false);
});
