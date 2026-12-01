import fs from "node:fs";
import path from "node:path";

import { sleep } from "./command.ts";
import { CancelRefusedError, JobError } from "./errors.ts";
import {
  findOrthophoto,
  findTexturedObj,
  readGeoref,
  readGsdCm,
  writeCenteredGlb,
  type MeshStats,
} from "./glb.ts";
import { nodeOdmContainerId, ensureNodeOdm } from "./lifecycle.ts";
import { isJobMetadata, type JobMetadata, type JobPreset } from "./metadata.ts";
import { NodeOdmClient, TASK_STATUS, type TaskInfo } from "./nodeodm.ts";
import { JOBS_DIR, RUNTIME_DIR, WORKSPACE_ROOT } from "./paths.ts";
import { assertSubmittable, runPreflight } from "./preflight.ts";
import { PRESETS, presetOptions } from "./presets.ts";
import { ingestZeroCopy } from "./zero-copy.ts";

export interface JobRunResult {
  readonly metadata: JobMetadata;
  readonly stats: MeshStats;
  readonly projectDir: string;
  readonly taskOutput: string;
  readonly objPath: string;
}

const TERMINAL = new Set<number>([TASK_STATUS.COMPLETED, TASK_STATUS.FAILED, TASK_STATUS.CANCELED]);

const TASK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fixture root under the configured workspace. Cancel cleanup must not walk into it. */
function fixtureRoot(): string {
  return path.resolve(WORKSPACE_ROOT, "fixtures");
}

export interface CancelResult {
  readonly uuid: string;
  readonly statusCode: number;
  readonly markerPath: string;
  readonly removedTaskDir: string;
  readonly taskDirExisted: boolean;
}

export async function cancelJob(uuid: string, protectedDirs: readonly string[] = []): Promise<CancelResult> {
  assertTaskUuid(uuid);
  const client = new NodeOdmClient();
  const before = await client.taskInfo(uuid);
  if (before.statusCode === TASK_STATUS.COMPLETED || before.statusCode === TASK_STATUS.FAILED) {
    const label = before.statusCode === TASK_STATUS.COMPLETED ? "COMPLETED" : "FAILED";
    throw new CancelRefusedError(
      `refusing to cancel task ${uuid}: status ${before.statusCode} is already ${label}`,
    );
  }
  if (before.statusCode !== TASK_STATUS.CANCELED) {
    await client.cancelTask(uuid);
  }
  let info = before;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    info = await client.taskInfo(uuid);
    if (info.statusCode === TASK_STATUS.CANCELED) break;
    await sleep(1000);
  }
  if (info.statusCode !== TASK_STATUS.CANCELED) {
    throw new JobError(`cancel of ${uuid} left status ${info.statusCode}`);
  }
  const markerPath = writeCanceledMarker(uuid, info.statusCode);
  const removed = removeTaskProject(uuid, protectedDirs);
  return {
    uuid,
    statusCode: info.statusCode,
    markerPath,
    removedTaskDir: removed.path,
    taskDirExisted: removed.existed,
  };
}

function assertTaskUuid(uuid: string): void {
  if (!TASK_UUID.test(uuid)) throw new JobError(`refusing to cancel non-uuid task ${uuid}`);
}

function writeCanceledMarker(uuid: string, statusCode: number): string {
  const jobDir = path.resolve(JOBS_DIR, uuid);
  assertInside(jobDir, path.resolve(JOBS_DIR), `job dir ${jobDir}`);
  fs.mkdirSync(jobDir, { recursive: true });
  const markerPath = path.join(jobDir, "job-status.json");
  const marker = {
    job_id: uuid,
    status: "canceled",
    task_status_code: statusCode,
  };
  fs.writeFileSync(markerPath, `${JSON.stringify(marker, null, 2)}\n`);
  return markerPath;
}

/**
 * Remove runtime/<uuid> only. Symlinks are unlinked and their targets are
 * not opened. A real file whose realpath leaves the task directory, or lands
 * in fixtures/ or the job's source_dir, aborts the cleanup.
 */
export function removeTaskProject(
  uuid: string,
  protectedDirs: readonly string[] = [],
): { path: string; existed: boolean } {
  assertTaskUuid(uuid);
  const runtimeRoot = path.resolve(RUNTIME_DIR);
  const target = path.resolve(runtimeRoot, uuid);
  assertInside(target, runtimeRoot, `task dir ${target}`);
  if (path.relative(runtimeRoot, target) !== uuid) {
    throw new JobError(`refusing to remove ${target}: not a single directory under runtime`);
  }
  const protectedRoots = sourceRoots(uuid, protectedDirs);
  for (const root of protectedRoots) {
    if (isInside(target, root) || isInside(root, target)) {
      throw new JobError(`refusing to remove ${target}: overlaps protected path ${root}`);
    }
  }
  if (!fs.existsSync(target)) return { path: target, existed: false };
  const listed = fs.lstatSync(target);
  if (listed.isSymbolicLink()) {
    throw new JobError(`refusing to remove symlink at ${target}`);
  }
  if (!listed.isDirectory()) {
    throw new JobError(`refusing to remove non-directory ${target}`);
  }
  const real = fs.realpathSync(target);
  if (path.relative(fs.realpathSync(runtimeRoot), real) !== uuid) {
    throw new JobError(`refusing to remove ${target}: realpath ${real} is not runtime/${uuid}`);
  }
  removeUnlinked(target, real, protectedRoots);
  return { path: target, existed: true };
}

function sourceRoots(uuid: string, protectedDirs: readonly string[]): string[] {
  const roots = [fixtureRoot(), ...protectedDirs.map((dir) => path.resolve(dir))];
  const metadataPath = path.join(JOBS_DIR, uuid, "metadata.json");
  if (!fs.existsSync(metadataPath)) return roots;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
    if (parsed !== null && typeof parsed === "object" && "source_dir" in parsed) {
      const source = (parsed as { source_dir?: unknown }).source_dir;
      if (typeof source === "string" && source.length > 0) roots.push(path.resolve(source));
    }
  } catch {
    roots.push(fixtureRoot());
  }
  return roots;
}

function removeUnlinked(directory: string, taskReal: string, protectedRoots: readonly string[]): void {
  for (const name of fs.readdirSync(directory)) {
    const child = path.join(directory, name);
    const listed = fs.lstatSync(child);
    if (listed.isSymbolicLink()) {
      fs.unlinkSync(child);
      continue;
    }
    const real = fs.realpathSync(child);
    if (!isInside(real, taskReal)) {
      throw new JobError(`refusing to remove ${child}: realpath ${real} leaves ${taskReal}`);
    }
    for (const root of protectedRoots) {
      if (isInside(real, root)) {
        throw new JobError(`refusing to remove ${child}: realpath ${real} is inside ${root}`);
      }
    }
    if (listed.isDirectory()) removeUnlinked(child, taskReal, protectedRoots);
    else fs.unlinkSync(child);
  }
  fs.rmdirSync(directory);
}

function assertInside(child: string, parent: string, label: string): void {
  if (!isInside(child, parent) || child === parent) {
    throw new JobError(`refusing to use ${label}: outside ${parent}`);
  }
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function runJob(input: {
  readonly sourceDir: string;
  readonly preset: JobPreset;
  readonly onProgress?: (info: TaskInfo) => void;
  readonly pollMs?: number;
}): Promise<JobRunResult> {
  const sourceDir = path.resolve(input.sourceDir);
  const started = Date.now();
  const preflight = runPreflight(sourceDir, path.join(JOBS_DIR, "_preflight", "preflight.json"));
  assertSubmittable(preflight);
  await ensureNodeOdm({ sourceDir });
  const containerId = await nodeOdmContainerId();
  const client = new NodeOdmClient();
  const ingested = await ingestZeroCopy({
    client,
    containerId,
    sourceDir,
    name: `m1-${input.preset}`,
    options: presetOptions(input.preset),
  });
  const jobDir = path.join(JOBS_DIR, ingested.uuid);
  fs.mkdirSync(jobDir, { recursive: true });
  fs.copyFileSync(path.join(JOBS_DIR, "_preflight", "preflight.json"), path.join(jobDir, "preflight.json"));

  const applied = new Set(
    ((ingested.taskInfo.raw as { options?: { name?: string }[] }).options ?? [])
      .map((option) => option.name)
      .filter((name): name is string => typeof name === "string"),
  );
  const missing = presetOptions(input.preset)
    .map((option) => option.name)
    .filter((name) => !applied.has(name));
  if (missing.length > 0) {
    await client.cancelTask(ingested.uuid);
    throw new JobError(`NodeODM dropped preset options: ${missing.join(", ")}`);
  }

  let info = ingested.taskInfo;
  while (!TERMINAL.has(info.statusCode)) {
    input.onProgress?.(info);
    await sleep(input.pollMs ?? 5_000);
    info = await client.taskInfo(ingested.uuid);
  }
  input.onProgress?.(info);
  const taskOutput = await client.taskOutput(ingested.uuid);
  if (info.statusCode === TASK_STATUS.CANCELED) {
    throw new JobError(`task ${ingested.uuid} was canceled`);
  }
  if (info.statusCode !== TASK_STATUS.COMPLETED) {
    throw new JobError(
      `task ${ingested.uuid} failed: ${info.errorMessage ?? "no error message"}\n${tail(taskOutput, 40)}`,
    );
  }

  const projectDir = path.join(RUNTIME_DIR, ingested.uuid);
  const objPath = findTexturedObj(projectDir);
  const georef = readGeoref(projectDir);
  const modelPath = path.join(jobDir, "model.glb");
  const maxTextureEdge = PRESETS[input.preset].maxTextureEdge;
  const written = await writeCenteredGlb({
    objPath,
    outputPath: modelPath,
    eastOffset: georef.east,
    northOffset: georef.north,
    ...(maxTextureEdge === null ? {} : { maxTextureEdge }),
  });
  const orthophoto = findOrthophoto(projectDir);
  let orthomosaicPath: string | null = null;
  if (orthophoto !== null) {
    orthomosaicPath = path.join(jobDir, "orthomosaic.tif");
    fs.copyFileSync(orthophoto, orthomosaicPath);
  }
  const processingSeconds =
    info.processingTimeMs >= 0 ? info.processingTimeMs / 1000 : (Date.now() - started) / 1000;
  const metadata: JobMetadata = {
    job_id: ingested.uuid,
    source_dir: sourceDir,
    preset: input.preset,
    crs: georef.crs,
    origin_offset_xyz: written.origin_offset_xyz,
    bounds_meters: written.stats.bounds_meters,
    gsd_cm: readGsdCm(projectDir, taskOutput),
    processing_seconds: processingSeconds,
    model_path: modelPath,
    orthomosaic_path: orthomosaicPath,
  };
  if (!isJobMetadata(metadata)) {
    throw new JobError(`metadata failed validation for ${ingested.uuid}`);
  }
  fs.writeFileSync(path.join(jobDir, "metadata.json"), `${JSON.stringify(metadata, null, 2)}\n`);
  fs.writeFileSync(path.join(jobDir, "glb-stats.json"), `${JSON.stringify(written.stats, null, 2)}\n`);
  fs.writeFileSync(path.join(jobDir, "task-output.txt"), taskOutput);
  return { metadata, stats: written.stats, projectDir, taskOutput, objPath };
}

function tail(text: string, lines: number): string {
  return text.split(/\r?\n/).slice(-lines).join("\n");
}
