import fs from "node:fs";
import path from "node:path";

import { validateJobMetadata } from "../../pipeline/src/metadata.ts";
import { isJobId } from "../shared/job-id.ts";
import type { SavedJob, ViewerJob } from "../shared/types.ts";

function realInside(file: string, parent: string): boolean {
  let fileReal: string;
  let parentReal: string;
  try {
    fileReal = fs.realpathSync(file);
    parentReal = fs.realpathSync(parent);
  } catch {
    return false;
  }
  const relative = path.relative(parentReal, fileReal);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function orthomosaicInside(jobDir: string, orthoPath: string | null): boolean {
  if (orthoPath === null) return false;
  if (!fs.existsSync(orthoPath)) return false;
  return realInside(orthoPath, jobDir);
}

function loadViewerJob(jobsDir: string, jobId: string): { job: ViewerJob; modifiedMs: number } | null {
  if (!isJobId(jobId)) return null;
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
  const metadata = validated.value;
  let modelStat: fs.Stats;
  try {
    modelStat = fs.statSync(modelPath);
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
  return { job, modifiedMs: modelStat.mtimeMs };
}

export function listSavedJobs(jobsDir: string): SavedJob[] {
  if (!fs.existsSync(jobsDir)) return [];
  const names = fs.readdirSync(jobsDir, { withFileTypes: true });
  const jobs: Array<{ job: ViewerJob; modifiedMs: number }> = [];
  for (const entry of names) {
    if (!entry.isDirectory()) continue;
    const loaded = loadViewerJob(jobsDir, entry.name);
    if (loaded) jobs.push(loaded);
  }
  jobs.sort((a, b) => b.modifiedMs - a.modifiedMs || a.job.job_id.localeCompare(b.job.job_id));
  return jobs.map((loaded) => ({
    job_id: loaded.job.job_id,
    preset: loaded.job.preset,
    gsd_cm: loaded.job.gsd_cm,
    processing_seconds: loaded.job.processing_seconds,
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
