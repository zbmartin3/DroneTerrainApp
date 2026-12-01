import fs from "node:fs";
import path from "node:path";

import { runCommand, sleep } from "./command.ts";
import { CancelRefusedError, PipelineError } from "./errors.ts";
import { fingerprintDirectory, fingerprintDocument } from "./fingerprint.ts";
import { cancelJob, removeTaskProject, runJob } from "./job.ts";
import { downNodeOdm, ensureNodeOdm, nodeOdmContainerId, restartNodeOdm, stopNodeOdm } from "./lifecycle.ts";
import type { JobPreset } from "./metadata.ts";
import { NodeOdmClient, TASK_STATUS } from "./nodeodm.ts";
import { JOBS_DIR, LOG_DIR, RUNTIME_DIR } from "./paths.ts";
import { assertSubmittable, runPreflight } from "./preflight.ts";
import { ingestZeroCopy } from "./zero-copy.ts";

function flag(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

function requireFlag(args: readonly string[], name: string): string {
  const value = flag(args, name);
  if (value === undefined || value.startsWith("--")) {
    throw new PipelineError("cli", `missing ${name}`);
  }
  return value;
}

async function spike(args: readonly string[]): Promise<void> {
  const sourceDir = path.resolve(requireFlag(args, "--source"));
  const logPath = path.resolve(flag(args, "--log") ?? path.join(LOG_DIR, "zero-copy-spike.log"));
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const lines: string[] = [];
  const log = (line: string): void => {
    lines.push(line);
    console.log(line);
  };
  const client = new NodeOdmClient();
  let failed: Error | null = null;
  try {
    log(`source_dir ${sourceDir}`);
    const before = fingerprintDirectory(sourceDir);
    log(`fixture_files ${before.files.length}`);
    log(`fixture_nlink ${[...new Set(before.files.map((file) => file.nlink))].join(",")}`);
    const info = await ensureNodeOdm({ sourceDir });
    log(`nodeodm_version ${info.version}`);
    const id = await nodeOdmContainerId();
    log(`container ${id}`);
    const ingested = await ingestZeroCopy({
      client,
      containerId: id,
      sourceDir,
      name: "m1-zero-copy-spike",
      options: [{ name: "gltf", value: true }],
    });
    log(`uuid ${ingested.uuid}`);
    log(`device_tmp ${ingested.deviceIds.tmp}`);
    log(`device_data ${ingested.deviceIds.data}`);
    log(`device_same ${ingested.deviceIds.tmp === ingested.deviceIds.data}`);
    for (const record of ingested.afterCommit) {
      log(`symlink ${record.name} -> ${record.target} size=${record.size ?? "?"} symlink=${record.symlink}`);
    }
    log(`images_count ${ingested.taskInfo.imagesCount}`);
    log(`task_status ${ingested.taskInfo.statusCode}`);
    let status = ingested.taskInfo.statusCode;
    try {
      await client.cancelTask(ingested.uuid);
      for (let attempt = 0; attempt < 30; attempt += 1) {
        status = (await client.taskInfo(ingested.uuid)).statusCode;
        if (status === TASK_STATUS.CANCELED || status === TASK_STATUS.FAILED) break;
        await sleep(1000);
      }
      log(`cancel_status ${status}`);
    } catch (error) {
      log(`cancel_error ${error instanceof Error ? error.message : String(error)}`);
    }
    const removed = removeTaskProject(ingested.uuid, [sourceDir]);
    log(`task_dir_removed ${removed.path} existed=${removed.existed} remains=${fs.existsSync(removed.path)}`);
    if (fs.existsSync(removed.path)) {
      throw new PipelineError("zero_copy", `spike left task dir ${removed.path}`);
    }
    const after = fingerprintDirectory(sourceDir);
    const beforeDoc = fingerprintDocument(before);
    const afterDoc = fingerprintDocument(after);
    log(`fingerprint_unchanged ${beforeDoc === afterDoc}`);
    log(`nlink_still_1 ${after.files.every((file) => file.nlink === 1)}`);
    if (beforeDoc !== afterDoc || after.files.some((file) => file.nlink !== 1)) {
      throw new PipelineError("zero_copy", "fixture fingerprint or nlink changed during the spike");
    }
    if (client.jpegBytesSent() || client.requestBytes() > 1_000_000) {
      throw new PipelineError(
        "zero_copy",
        `HTTP carried image bytes (requestBytes=${client.requestBytes()} jpegMagic=${client.jpegBytesSent()})`,
      );
    }
  } catch (error) {
    failed = error instanceof Error ? error : new Error(String(error));
    log(`spike_error ${failed.message}`);
  }
  log("http_exchanges");
  for (const exchange of client.exchanges) {
    log(
      `${exchange.method} ${exchange.path} requestBytes=${exchange.requestBytes} contentType=${exchange.requestContentType ?? "-"} status=${exchange.responseStatus} responseBytes=${exchange.responseBytes} jpegMagic=${exchange.jpegMagicInRequest}`,
    );
  }
  log(`http_request_bytes_total ${client.requestBytes()}`);
  log(`http_jpeg_magic ${client.jpegBytesSent()}`);
  fs.writeFileSync(logPath, `${lines.join("\n")}\n`, "utf8");
  if (failed) throw failed;
}


async function cancelDemo(args: readonly string[]): Promise<void> {
  const sourceDir = path.resolve(requireFlag(args, "--source"));
  const completedUuid = requireFlag(args, "--completed");
  const logPath = path.resolve(flag(args, "--log") ?? path.join(LOG_DIR, "cancel.log"));
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const lines: string[] = [];
  const log = (line: string): void => {
    lines.push(line);
    console.log(line);
  };
  const client = new NodeOdmClient();
  try {
    await ensureNodeOdm({ sourceDir });
    const id = await nodeOdmContainerId();
    log(`container ${id}`);
    log(`defunct_before ${await defunctReport(id)}`);
    const { presetOptions } = await import("./presets.ts");
    const ingested = await ingestZeroCopy({
      client,
      containerId: id,
      sourceDir,
      name: "m1-cancel-demo",
      options: presetOptions("fast_preview"),
    });
    const taskDir = path.join(RUNTIME_DIR, ingested.uuid);
    log(`uuid ${ingested.uuid}`);
    log(`status_before_cancel ${ingested.taskInfo.statusCode}`);
    log(`task_dir_before ${taskDir} exists=${fs.existsSync(taskDir)}`);
    const canceled = await cancelJob(ingested.uuid);
    log(`cancel_status ${canceled.statusCode}`);
    log(`marker ${canceled.markerPath}`);
    log(`marker_body ${fs.readFileSync(canceled.markerPath, "utf8").trim()}`);
    log(`removed_task_dir ${canceled.removedTaskDir} existed_before_remove=${canceled.taskDirExisted}`);
    log(`task_dir_after exists=${fs.existsSync(taskDir)}`);
    log(`job_dir ${path.join(JOBS_DIR, ingested.uuid)}`);
    log(`metadata_written ${fs.existsSync(path.join(JOBS_DIR, ingested.uuid, "metadata.json"))}`);
    const completedDir = path.join(RUNTIME_DIR, completedUuid);
    const completedMeta = path.join(JOBS_DIR, completedUuid, "metadata.json");
    const completedMarker = path.join(JOBS_DIR, completedUuid, "job-status.json");
    log(`completed_task_dir_before ${completedDir} exists=${fs.existsSync(completedDir)}`);
    log(`completed_metadata_before exists=${fs.existsSync(completedMeta)}`);
    try {
      await cancelJob(completedUuid);
      log("completed_cancel UNEXPECTED_SUCCESS");
      throw new PipelineError("job", `cancel of completed task ${completedUuid} was not refused`);
    } catch (error) {
      if (!(error instanceof CancelRefusedError)) throw error;
      log(`completed_cancel_refused ${error.message}`);
    }
    log(`completed_task_dir_after exists=${fs.existsSync(completedDir)}`);
    log(`completed_metadata_after exists=${fs.existsSync(completedMeta)}`);
    log(`completed_marker_absent ${!fs.existsSync(completedMarker)}`);
    log(`defunct_after ${await defunctReport(id)}`);
    if (canceled.statusCode !== TASK_STATUS.CANCELED) {
      throw new PipelineError("job", `cancel left status ${canceled.statusCode}`);
    }
    if (fs.existsSync(taskDir)) throw new PipelineError("job", `task dir still present: ${taskDir}`);
    if (!fs.existsSync(canceled.markerPath)) throw new PipelineError("job", "canceled marker missing");
  } finally {
    fs.writeFileSync(logPath, `${lines.join("\n")}\n`, "utf8");
  }
}

async function defunctReport(containerId: string): Promise<string> {
  try {
    const listed = await runCommand("docker", ["exec", containerId, "ps", "-ax", "-o", "pid,stat,comm"]);
    const zombies = listed.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => (line.split(/\s+/)[1] ?? "").startsWith("Z"));
    return `count=${zombies.length}${zombies.length > 0 ? ` ${zombies.join(" | ")}` : ""}`;
  } catch (error) {
    return `unavailable ${error instanceof Error ? error.message : String(error)}`;
  }
}

async function main(): Promise<void> {
  const [command, ...tail] = process.argv.slice(2);
  if (command === "lifecycle") {
    const [sub, ...rest] = tail;
    if (sub === "up") {
      const source = flag(rest, "--source");
      const info = await ensureNodeOdm(source === undefined ? {} : { sourceDir: path.resolve(source) });
      console.log(JSON.stringify(info.raw, null, 2));
      return;
    }
    if (sub === "stop") {
      await stopNodeOdm();
      console.log("stopped");
      return;
    }
    if (sub === "down") {
      await downNodeOdm();
      console.log("down");
      return;
    }
    if (sub === "restart") {
      const source = flag(rest, "--source");
      const info = await restartNodeOdm(source === undefined ? {} : { sourceDir: path.resolve(source) });
      console.log(JSON.stringify({ version: info.version, taskQueueCount: info.taskQueueCount }));
      return;
    }
  }
  if (command === "preflight") {
    const report = runPreflight(requireFlag(tail, "--source"), requireFlag(tail, "--out"));
    if (flag(tail, "--require-pass") === "true") assertSubmittable(report);
    console.log(JSON.stringify({ pass: report.pass, image_count: report.image_count, valid_gps_count: report.valid_gps_count }));
    return;
  }
  if (command === "spike") {
    await spike(tail);
    return;
  }
  if (command === "job" && tail[0] === "run") {
    const rest = tail.slice(1);
    const preset = requireFlag(rest, "--preset");
    if (preset !== "fast_preview" && preset !== "high_detail") {
      throw new PipelineError("cli", `unknown preset ${preset}`);
    }
    const evidence = path.resolve(requireFlag(rest, "--evidence"));
    fs.mkdirSync(evidence, { recursive: true });
    const progressPath = path.join(evidence, "progress.log");
    const result = await runJob({
      sourceDir: requireFlag(rest, "--source"),
      preset: preset as JobPreset,
      onProgress: (info) => {
        const line = `${new Date().toISOString()} status=${info.statusCode} progress=${info.progress} images=${info.imagesCount}\n`;
        fs.appendFileSync(progressPath, line);
        console.log(line.trim());
      },
    });
    fs.copyFileSync(path.join(path.dirname(result.metadata.model_path), "metadata.json"), path.join(evidence, "metadata.json"));
    fs.writeFileSync(path.join(evidence, "glb-stats.json"), `${JSON.stringify(result.stats, null, 2)}\n`);
    const lines = result.taskOutput.split(/\r?\n/);
    fs.writeFileSync(path.join(evidence, "task-output-tail.txt"), `${lines.slice(-80).join("\n")}\n`);
    fs.writeFileSync(path.join(evidence, "obj-path.txt"), `${result.objPath}\n`);
    console.log(JSON.stringify(result.metadata, null, 2));
    return;
  }
  if (command === "job" && tail[0] === "cancel") {
    const result = await cancelJob(requireFlag(tail.slice(1), "--uuid"));
    console.log(JSON.stringify(result));
    return;
  }
  if (command === "job" && tail[0] === "cancel-demo") {
    await cancelDemo(tail.slice(1));
    return;
  }
  throw new PipelineError(
    "cli",
    "usage: lifecycle up|stop|down|restart [--source dir] | preflight --source dir --out file [--require-pass true] | spike --source dir [--log file] | job run --source dir --preset fast_preview|high_detail --evidence dir | job cancel --uuid id | job cancel-demo --source dir --completed uuid --log file",
  );
}

main().catch((error: unknown) => {
  if (error instanceof PipelineError) {
    console.error(`${error.code}: ${error.message}`);
    if (error.cause instanceof Error) console.error(error.cause.message);
  } else if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(String(error));
  }
  process.exitCode = 1;
});
