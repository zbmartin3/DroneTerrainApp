import fs from "node:fs";
import path from "node:path";

import { remapJobMetadataPaths } from "../../pipeline/src/legacy-paths.ts";
import { validateJobMetadata } from "../../pipeline/src/metadata.ts";
import { isJobId } from "../shared/job-id.ts";
import { SAVED_JOB_STATUSES, type SavedJob, type SavedJobStatus, type ViewerJob } from "../shared/types.ts";
import { workspaceRoot } from "./workspace.ts";

/** Cancel is the default and the escape button. Delete is an explicit choice. */
export const DELETE_JOB_BUTTONS = ["Delete saved model", "Cancel"] as const;
export const DELETE_JOB_CONFIRM_INDEX = 0;
export const DELETE_JOB_CANCEL_INDEX = 1;

export function deleteJobConfirmed(responseIndex: number): boolean {
  return responseIndex === DELETE_JOB_CONFIRM_INDEX;
}

export class JobDeleteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobDeleteError";
  }
}

const STATUS_VALUES = new Set<string>(SAVED_JOB_STATUSES);

function nativeReal(file: string): string {
  return fs.realpathSync.native(file);
}

/** The id must be one of the directory names readdir returned, byte for byte. */
export function isListedJobName(jobsDirectory: string, jobId: string): boolean {
  if (!isJobId(jobId)) return false;
  let names: string[];
  try {
    names = fs.readdirSync(jobsDirectory);
  } catch {
    return false;
  }
  return names.includes(jobId);
}

function realInside(file: string, parent: string): boolean {
  let fileReal: string;
  let parentReal: string;
  try {
    fileReal = nativeReal(file);
    parentReal = nativeReal(parent);
  } catch {
    return false;
  }
  const relative = path.relative(parentReal, fileReal);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function orthomosaicInside(jobDir: string, orthoPath: string | null): boolean {
  const local = path.join(jobDir, "orthomosaic.tif");
  if (fs.existsSync(local) && realInside(local, jobDir)) return true;
  if (orthoPath === null) return false;
  if (!fs.existsSync(orthoPath)) return false;
  return realInside(orthoPath, jobDir);
}

function readStatus(jobDir: string): SavedJobStatus {
  const marker = path.join(jobDir, "job-status.json");
  if (!fs.existsSync(marker) || !realInside(marker, jobDir)) return "complete";
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(marker, "utf8"));
    if (typeof parsed === "object" && parsed !== null && "status" in parsed) {
      const status = (parsed as { status: unknown }).status;
      if (typeof status === "string" && STATUS_VALUES.has(status)) return status as SavedJobStatus;
    }
  } catch {
    return "complete";
  }
  return "complete";
}

function readImageCount(jobDir: string): number | null {
  const file = path.join(jobDir, "preflight.json");
  if (!fs.existsSync(file) || !realInside(file, jobDir)) return null;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof parsed !== "object" || parsed === null || !("image_count" in parsed)) return null;
    const count = (parsed as { image_count: unknown }).image_count;
    if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return null;
    return count;
  } catch {
    return null;
  }
}

function loadViewerJob(jobsDir: string, jobId: string): {
  job: ViewerJob;
  modifiedMs: number;
  date: string;
  status: SavedJobStatus;
  imageCount: number | null;
} | null {
  if (!isListedJobName(jobsDir, jobId)) return null;
  const jobDir = path.join(jobsDir, jobId);
  const metadataPath = path.join(jobDir, "metadata.json");
  const modelPath = path.join(jobDir, "model.glb");
  if (!fs.existsSync(metadataPath) || !fs.existsSync(modelPath)) return null;
  if (!realInside(modelPath, jobDir)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
  } catch {
    return null;
  }
  const validated = validateJobMetadata(parsed);
  if (!validated.ok || validated.value.job_id !== jobId) return null;
  const metadata = remapJobMetadataPaths(validated.value, workspaceRoot());
  let modelStat: fs.Stats;
  let metadataStat: fs.Stats;
  try {
    modelStat = fs.statSync(modelPath);
    metadataStat = fs.statSync(metadataPath);
  } catch {
    return null;
  }
  if (!modelStat.isFile() || modelStat.size <= 0) return null;
  const job: ViewerJob = {
    job_id: metadata.job_id,
    preset: metadata.preset,
    crs: metadata.crs,
    origin_offset_xyz: [metadata.origin_offset_xyz[0], metadata.origin_offset_xyz[1], metadata.origin_offset_xyz[2]],
    bounds_meters: {
      min_xyz: [metadata.bounds_meters.min_xyz[0], metadata.bounds_meters.min_xyz[1], metadata.bounds_meters.min_xyz[2]],
      max_xyz: [metadata.bounds_meters.max_xyz[0], metadata.bounds_meters.max_xyz[1], metadata.bounds_meters.max_xyz[2]],
    },
    gsd_cm: metadata.gsd_cm,
    processing_seconds: metadata.processing_seconds,
    byte_size: modelStat.size,
    has_orthomosaic: orthomosaicInside(jobDir, metadata.orthomosaic_path),
  };
  return {
    job,
    modifiedMs: modelStat.mtimeMs,
    date: new Date(metadataStat.mtimeMs).toISOString(),
    status: readStatus(jobDir),
    imageCount: readImageCount(jobDir),
  };
}

export function listSavedJobs(jobsDir: string): SavedJob[] {
  if (!fs.existsSync(jobsDir)) return [];
  const names = fs.readdirSync(jobsDir, { withFileTypes: true });
  const jobs: Array<{ job: ViewerJob; modifiedMs: number; date: string; status: SavedJobStatus; imageCount: number | null }> = [];
  for (const entry of names) {
    if (!entry.isDirectory()) continue;
    const loaded = loadViewerJob(jobsDir, entry.name);
    if (loaded) jobs.push(loaded);
  }
  jobs.sort((a, b) => b.modifiedMs - a.modifiedMs || a.job.job_id.localeCompare(b.job.job_id));
  return jobs.map((loaded) => ({
    job_id: loaded.job.job_id,
    preset: loaded.job.preset,
    status: loaded.status,
    date: loaded.date,
    processing_seconds: loaded.job.processing_seconds,
    image_count: loaded.imageCount,
    gsd_cm: loaded.job.gsd_cm,
    byte_size: loaded.job.byte_size,
    has_orthomosaic: loaded.job.has_orthomosaic,
    modified_ms: loaded.modifiedMs,
  }));
}

export function readSavedJob(jobsDir: string, jobId: string): ViewerJob {
  const loaded = loadViewerJob(jobsDir, jobId);
  if (loaded === null) throw new Error("That saved model could not be opened.");
  return loaded.job;
}

function contained(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

interface DeletePlan {
  symlinks: string[];
  files: string[];
  dirs: string[];
}

/**
 * Remove one job directory that realpaths to exactly `<jobs>/<jobId>`.
 * The whole tree is checked before anything is unlinked. A symlink is
 * unlinked and never followed. A hard link (nlink > 1) refuses the delete
 * so a source photo is not unlinked and nothing else is removed either.
 */
export function deleteSavedJob(jobsDirectory: string, jobId: string): void {
  if (!isListedJobName(jobsDirectory, jobId)) {
    throw new JobDeleteError(isJobId(jobId) ? "That saved model is not in the job history." : "Choose a saved model.");
  }
  let jobsReal: string;
  try {
    jobsReal = nativeReal(jobsDirectory);
  } catch {
    throw new JobDeleteError("That saved model could not be deleted.");
  }
  const jobPath = path.join(jobsDirectory, jobId);
  let listed: fs.Stats;
  try {
    listed = fs.lstatSync(jobPath);
  } catch {
    throw new JobDeleteError("That saved model is not in the job history.");
  }
  if (listed.isSymbolicLink() || !listed.isDirectory()) {
    throw new JobDeleteError("That saved model could not be deleted.");
  }
  let jobReal: string;
  try {
    jobReal = nativeReal(jobPath);
  } catch {
    throw new JobDeleteError("That saved model could not be deleted.");
  }
  if (path.relative(jobsReal, jobReal) !== jobId) {
    throw new JobDeleteError("That saved model could not be deleted.");
  }
  const plan: DeletePlan = { symlinks: [], files: [], dirs: [] };
  planContained(jobReal, jobReal, plan);
  plan.dirs.push(jobReal);
  for (const link of plan.symlinks) fs.unlinkSync(link);
  for (const file of plan.files) fs.unlinkSync(file);
  for (const dir of plan.dirs) fs.rmdirSync(dir);
}

function planContained(dir: string, jobReal: string, plan: DeletePlan): void {
  for (const name of fs.readdirSync(dir)) {
    if (name.length === 0 || name === "." || name === ".." || name.includes("/") || name.includes("\0")) {
      throw new JobDeleteError("That saved model could not be deleted.");
    }
    const child = path.join(dir, name);
    const listed = fs.lstatSync(child);
    if (listed.isSymbolicLink()) {
      plan.symlinks.push(child);
      continue;
    }
    let childReal: string;
    try {
      childReal = nativeReal(child);
    } catch {
      throw new JobDeleteError("That saved model could not be deleted.");
    }
    if (!contained(childReal, jobReal)) throw new JobDeleteError("That saved model could not be deleted.");
    if (listed.isDirectory()) {
      planContained(childReal, jobReal, plan);
      plan.dirs.push(child);
      continue;
    }
    if (!listed.isFile() || listed.nlink !== 1) throw new JobDeleteError("That saved model could not be deleted.");
    plan.files.push(child);
  }
}
