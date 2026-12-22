import fs from "node:fs";
import path from "node:path";

import { IPC } from "../shared/channels.ts";
import { isJobId } from "../shared/job-id.ts";
import { JOB_PRESETS, type AppSnapshot, type JobPreset } from "../shared/types.ts";

export type IpcDecision =
  | { ok: true; preset?: JobPreset; jobId?: string; overlay?: unknown }
  | { ok: false; message: string };

const PRESETS = new Set<string>(JOB_PRESETS);
const NO_PAYLOAD = new Set<string>([
  IPC.getState,
  IPC.pickFolder,
  IPC.startJob,
  IPC.cancelJob,
  IPC.retry,
  IPC.listJobs,
  IPC.engineStatus,
]);
const BROWSE = new Set<AppSnapshot["phase"]>(["ready", "complete", "canceled", "failed"]);

/**
 * Renderer messages cannot supply a folder path. The native dialog is the only
 * source of a source_dir. D3: a running job keeps the bind it started with,
 * so the folder cannot change until that job finishes or is canceled.
 */
export function validateIpc(channel: unknown, payload: unknown, state: AppSnapshot): IpcDecision {
  if (typeof channel !== "string") return { ok: false, message: "Unknown request." };
  if (channel === IPC.logMemory) {
    if (typeof payload !== "string" || !PRESETS.has(payload)) {
      return { ok: false, message: "Choose fast preview or high detail." };
    }
    if (!BROWSE.has(state.phase)) {
      return { ok: false, message: "The viewer is not open." };
    }
    return { ok: true, preset: payload as JobPreset };
  }
  if (channel === IPC.readJob || channel === IPC.exportJob || channel === IPC.deleteJob || channel === IPC.loadDesignOverlay) {
    if (typeof payload !== "string" || !isJobId(payload)) {
      return { ok: false, message: "Choose a saved model." };
    }
    if (!BROWSE.has(state.phase)) {
      return { ok: false, message: "Saved models cannot be opened while a job is running." };
    }
    return { ok: true, jobId: payload };
  }
  if (channel === IPC.saveDesignOverlay) {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return { ok: false, message: "The design overlay could not be saved." };
    }
    const record = payload as { jobId?: unknown; overlay?: unknown };
    if (typeof record.jobId !== "string" || !isJobId(record.jobId)) {
      return { ok: false, message: "Choose a saved model." };
    }
    if (!BROWSE.has(state.phase)) {
      return { ok: false, message: "Saved models cannot be opened while a job is running." };
    }
    return { ok: true, jobId: record.jobId, overlay: record.overlay };
  }
  if (channel === IPC.listJobs && !BROWSE.has(state.phase)) {
    return { ok: false, message: "Saved models cannot be opened while a job is running." };
  }
  if (channel === IPC.setPreset) {
    if (typeof payload !== "string" || !PRESETS.has(payload)) {
      return { ok: false, message: "Choose fast preview or high detail." };
    }
    if (!state.presetEnabled) {
      return { ok: false, message: "The preset cannot be changed while a job is running." };
    }
    return { ok: true, preset: payload as JobPreset };
  }
  if (!NO_PAYLOAD.has(channel)) return { ok: false, message: "Unknown request." };
  if (payload !== undefined) {
    return { ok: false, message: "This request does not accept a folder path or other input." };
  }
  if (channel === IPC.pickFolder && !state.pickerEnabled) {
    return { ok: false, message: "The photo folder cannot be changed while a job is running." };
  }
  if (channel === IPC.startJob && !state.startEnabled) {
    return { ok: false, message: state.blockReason ?? "The terrain job cannot start yet." };
  }
  if (channel === IPC.cancelJob && !state.cancelEnabled) {
    return { ok: false, message: "There is no running job to cancel." };
  }
  if (channel === IPC.retry && !state.retryEnabled) {
    return { ok: false, message: "There is nothing to retry." };
  }
  return { ok: true };
}

export function validateChosenDirectory(
  folderPath: unknown,
): { ok: true; path: string } | { ok: false; message: string } {
  if (typeof folderPath !== "string" || folderPath.length === 0 || folderPath.includes("\0")) {
    return { ok: false, message: "Choose a folder of drone photos." };
  }
  if (!path.isAbsolute(folderPath)) {
    return { ok: false, message: "The photo folder must be a full path on this Mac." };
  }
  const resolved = path.resolve(folderPath);
  let listed: fs.Stats;
  try {
    listed = fs.statSync(resolved);
  } catch {
    return { ok: false, message: "That folder can't be read. Choose a folder of drone photos." };
  }
  if (!listed.isDirectory()) {
    return { ok: false, message: "Choose a folder, not a single file." };
  }
  return { ok: true, path: resolved };
}
