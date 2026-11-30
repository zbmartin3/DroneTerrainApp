import fs from "node:fs";
import path from "node:path";

import { sleep } from "./command.ts";
import { JobError } from "./errors.ts";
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
import { JOBS_DIR, RUNTIME_DIR } from "./paths.ts";
import { assertSubmittable, runPreflight } from "./preflight.ts";
import { presetOptions } from "./presets.ts";
import { ingestZeroCopy } from "./zero-copy.ts";

export interface JobRunResult {
  readonly metadata: JobMetadata;
  readonly stats: MeshStats;
  readonly projectDir: string;
  readonly taskOutput: string;
  readonly objPath: string;
}

const TERMINAL = new Set<number>([TASK_STATUS.COMPLETED, TASK_STATUS.FAILED, TASK_STATUS.CANCELED]);

export async function cancelJob(uuid: string): Promise<TaskInfo> {
  const client = new NodeOdmClient();
  await client.cancelTask(uuid);
  return client.taskInfo(uuid);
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
  const written = await writeCenteredGlb({
    objPath,
    outputPath: modelPath,
    eastOffset: georef.east,
    northOffset: georef.north,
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
