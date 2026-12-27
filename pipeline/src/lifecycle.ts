import fs from "node:fs";
import path from "node:path";

import { CommandError, runCommand, sleep, type CommandRunner } from "./command.ts";
import {
  ComposeError,
  DockerContextError,
  DockerSocketError,
  HealthCheckError,
  ImagePullError,
  OrbStackError,
} from "./errors.ts";
import {
  COMPOSE_FILE,
  COMPOSE_OVERRIDE,
  COMPOSE_PROJECT_NAME,
  DOCKER_CONTEXT,
  DOCKER_SOCKET,
  NODEODM_IMAGE,
  NODEODM_PLATFORM,
  NODEODM_URL,
  RUNTIME_DIR,
  composeProcessEnv,
} from "./paths.ts";

export interface LifecycleOptions {
  /** Absolute folder to bind read-only at the same path. Omit for no source bind. */
  readonly sourceDir?: string;
  readonly healthTimeoutMs?: number;
  readonly healthIntervalMs?: number;
}

export interface NodeOdmInfo {
  readonly version: string;
  readonly taskQueueCount: number;
  readonly raw: unknown;
}

interface MountInfo {
  readonly Type?: string;
  readonly Source?: string;
  readonly Destination?: string;
  readonly RW?: boolean;
}

export type NodeOdmIdleState = "idle" | "busy" | "unknown";

/** Stand-ins used by unit tests. Production omits this and calls the real commands. */
export interface EnsureNodeOdmControl {
  readonly runCommand?: CommandRunner;
  readonly socketExists?: () => boolean;
  readonly skipOrbStack?: boolean;
  readonly skipImagePull?: boolean;
  readonly idleState?: () => Promise<NodeOdmIdleState>;
  readonly waitHealthy?: () => Promise<NodeOdmInfo>;
  readonly runtimeDir?: string;
  readonly composeFile?: string;
  readonly composeOverride?: string;
  readonly readlinkTmp?: () => Promise<string>;
}

function yamlQuote(value: string): string {
  return JSON.stringify(value);
}

function composeArgs(extra: readonly string[], composeFile: string, overrideFile: string): string[] {
  const args = ["compose", "-p", COMPOSE_PROJECT_NAME, "-f", composeFile];
  if (fs.existsSync(overrideFile)) args.push("-f", overrideFile);
  args.push(...extra);
  return args;
}

function runCompose(
  run: CommandRunner,
  args: readonly string[],
): ReturnType<typeof runCommand> {
  return run("docker", args, { env: composeProcessEnv() });
}

function overrideYaml(sourceDir: string): string {
  const resolved = path.resolve(sourceDir);
  if (!path.isAbsolute(resolved)) {
    throw new ComposeError(`source_dir is not absolute: ${sourceDir}`);
  }
  return [
    "# Generated per job. Bind mount only. Not a named volume.",
    "services:",
    "  nodeodm:",
    "    volumes:",
    "      - type: bind",
    `        source: ${yamlQuote(resolved)}`,
    `        target: ${yamlQuote(resolved)}`,
    "        read_only: true",
    "",
  ].join("\n");
}

function writeOverride(sourceDir: string, runtimeDir: string, overrideFile: string): void {
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.writeFileSync(overrideFile, overrideYaml(sourceDir), "utf8");
}

function clearOverride(overrideFile: string): void {
  if (fs.existsSync(overrideFile)) fs.unlinkSync(overrideFile);
}

function overrideWouldChange(overrideFile: string, sourceDir: string | undefined): boolean {
  if (sourceDir === undefined) return fs.existsSync(overrideFile);
  if (!fs.existsSync(overrideFile)) return true;
  try {
    return fs.readFileSync(overrideFile, "utf8") !== overrideYaml(sourceDir);
  } catch {
    return true;
  }
}

/**
 * `orb status` prints "Stopped" and exits 1 when OrbStack is stopped.
 * A captured non-zero exit is status text. Only a missing or unexecutable
 * `orb` binary (ENOENT, EACCES, or any other spawn failure) is an error.
 */
async function orbStatusText(run: CommandRunner): Promise<string> {
  try {
    const result = await run("orb", ["status"]);
    return `${result.stdout}\n${result.stderr}`;
  } catch (error) {
    if (error instanceof CommandError && error.exitCode !== null) {
      return `${error.stdout}\n${error.stderr}`;
    }
    throw new OrbStackError("orb status failed", { cause: error });
  }
}

async function waitForSocket(
  timeoutMs: number,
  run: CommandRunner,
  socketExists: () => boolean,
): Promise<void> {
  const started = Date.now();
  let last = "docker socket not ready";
  while (Date.now() - started < timeoutMs) {
    if (socketExists()) {
      try {
        await run("docker", ["info"]);
        return;
      } catch (error) {
        last = error instanceof Error ? error.message : String(error);
      }
    } else {
      last = `missing ${DOCKER_SOCKET}`;
    }
    await sleep(1000);
  }
  throw new DockerSocketError(
    `timed out after ${timeoutMs}ms waiting for the OrbStack docker socket (${last})`,
  );
}

/** Stand-ins used by unit tests. Production omits this and calls the real commands. */
export interface EnsureOrbStackControl {
  readonly runCommand?: CommandRunner;
  readonly socketExists?: () => boolean;
}

/** Start OrbStack if it is stopped. `orb start`, then `open -a OrbStack`. */
export async function ensureOrbStack(
  timeoutMs = 120_000,
  control: EnsureOrbStackControl = {},
): Promise<void> {
  const run = control.runCommand ?? runCommand;
  const socketExists = control.socketExists ?? (() => fs.existsSync(DOCKER_SOCKET));
  const status = await orbStatusText(run);
  if (!/Running/i.test(status)) {
    let started = false;
    try {
      await run("orb", ["start"]);
      started = true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      try {
        await run("open", ["-a", "OrbStack"]);
        started = true;
      } catch (fallback) {
        const fallbackDetail = fallback instanceof Error ? fallback.message : String(fallback);
        throw new OrbStackError(
          `OrbStack is not running. orb start failed (${detail}). open -a OrbStack failed (${fallbackDetail}).`,
          { cause: fallback },
        );
      }
    }
    if (!started) throw new OrbStackError("OrbStack did not start");
  }
  try {
    await waitForSocket(timeoutMs, run, socketExists);
  } catch (error) {
    if (/Running/i.test(status)) throw error;
    try {
      await run("open", ["-a", "OrbStack"]);
    } catch (fallback) {
      throw new OrbStackError("OrbStack socket did not appear and open -a OrbStack failed", {
        cause: fallback,
      });
    }
    await waitForSocket(timeoutMs, run, socketExists);
  }
}

export async function ensureDockerContext(run: CommandRunner = runCommand): Promise<void> {
  try {
    await run("docker", ["context", "use", DOCKER_CONTEXT]);
    const shown = await run("docker", ["context", "show"]);
    const name = shown.stdout.trim();
    if (name !== DOCKER_CONTEXT) {
      throw new DockerContextError(`docker context is ${name}, expected ${DOCKER_CONTEXT}`);
    }
  } catch (error) {
    if (error instanceof DockerContextError) throw error;
    throw new DockerContextError("failed to select the orbstack docker context", { cause: error });
  }
}

export async function pullNodeOdmImage(run: CommandRunner = runCommand): Promise<void> {
  try {
    await run("docker", ["pull", "--platform", NODEODM_PLATFORM, NODEODM_IMAGE]);
  } catch (error) {
    throw new ImagePullError(`failed to pull ${NODEODM_IMAGE} for ${NODEODM_PLATFORM}`, {
      cause: error,
    });
  }
}

async function containerId(
  run: CommandRunner,
  composeFile: string,
  overrideFile: string,
): Promise<string | null> {
  try {
    const result = await runCompose(run, composeArgs(["ps", "-aq", "nodeodm"], composeFile, overrideFile));
    const id = result.stdout.trim().split("\n").filter(Boolean)[0];
    return id ?? null;
  } catch {
    return null;
  }
}

export async function nodeOdmContainerId(): Promise<string> {
  const id = await containerId(runCommand, COMPOSE_FILE, COMPOSE_OVERRIDE);
  if (!id) throw new ComposeError("NodeODM container is not present");
  return id;
}

async function inspectMounts(run: CommandRunner, id: string): Promise<MountInfo[]> {
  const result = await run("docker", ["inspect", id, "--format", "{{json .Mounts}}"]);
  const parsed: unknown = JSON.parse(result.stdout);
  return Array.isArray(parsed) ? (parsed as MountInfo[]) : [];
}

function sourceBindReady(mounts: readonly MountInfo[], sourceDir: string): boolean {
  const resolved = path.resolve(sourceDir);
  return mounts.some(
    (mount) =>
      mount.Type === "bind" &&
      mount.Source === resolved &&
      mount.Destination === resolved &&
      mount.RW === false,
  );
}

function resolvedMountSource(source: string | undefined): string | null {
  if (source === undefined || source.length === 0) return null;
  return path.resolve(source);
}

function samePathBind(mount: MountInfo): boolean {
  const source = resolvedMountSource(mount.Source);
  if (source === null || mount.Destination === undefined || mount.Destination.length === 0) return false;
  return path.resolve(mount.Destination) === source;
}

/**
 * Per-job photo bind: read-only, source and destination are the same absolute
 * folder, and that folder is not the runtime directory.
 */
function isPhotoSourceBind(mount: MountInfo, runtimeDir: string, dataSource: string | null): boolean {
  if (mount.Type !== "bind" || mount.RW !== false || !samePathBind(mount)) return false;
  const source = resolvedMountSource(mount.Source);
  if (source === null) return false;
  if (source === path.resolve(runtimeDir)) return false;
  if (dataSource !== null && source === dataSource) return false;
  return true;
}

function isRuntimeBind(mount: MountInfo, runtimeDir: string, dataSource: string | null): boolean {
  if (mount.Type !== "bind") return false;
  if (mount.Destination === "/var/www/data") return true;
  if (!samePathBind(mount)) return false;
  if (isPhotoSourceBind(mount, runtimeDir, dataSource)) return false;
  const source = resolvedMountSource(mount.Source);
  if (source === null) return false;
  if (source === path.resolve(runtimeDir)) return true;
  if (dataSource !== null && source === dataSource) return true;
  return path.basename(source) === "runtime" && mount.RW !== false;
}

/** True when the NodeODM runtime binds are not the current workspace runtime. */
export function runtimeMountsAreStale(mounts: readonly MountInfo[], runtimeDir: string): boolean {
  const expected = path.resolve(runtimeDir);
  const dataMount = mounts.find((mount) => mount.Type === "bind" && mount.Destination === "/var/www/data");
  const dataSource = dataMount === undefined ? null : resolvedMountSource(dataMount.Source);
  if (dataSource !== null && dataSource !== expected) return true;
  const runtimeBinds = mounts.filter((mount) => isRuntimeBind(mount, runtimeDir, dataSource));
  if (runtimeBinds.length === 0) return true;
  return runtimeBinds.some((mount) => resolvedMountSource(mount.Source) !== expected);
}

export const STALE_MOUNT_DEFERRED_MESSAGE =
  "NodeODM is still bound to the previous workspace folder. It was left running because a job is active or its idle state could not be determined. Other containers were not changed.";

function listedTaskUuid(item: unknown): string | null {
  if (item === null || typeof item !== "object") return null;
  const uuid = (item as { uuid?: unknown }).uuid;
  return typeof uuid === "string" && uuid.length > 0 ? uuid : null;
}

function taskInfoState(body: unknown, uuid: string): NodeOdmIdleState | "gone" {
  if (body === null || typeof body !== "object") return "unknown";
  const record = body as { error?: unknown; uuid?: unknown; status?: { code?: unknown } };
  if (typeof record.error === "string") {
    // NodeODM 3.6.2 answers a missing task with HTTP 200 and `{ error: "<uuid> not found" }`.
    return record.error.includes("not found") ? "gone" : "unknown";
  }
  if (record.uuid !== undefined && record.uuid !== uuid) return "unknown";
  const code = record.status?.code;
  if (code === 10 || code === 20) return "busy";
  if (code === 30 || code === 40 || code === 50) return "idle";
  return "unknown";
}

async function readListedTaskState(
  uuid: string,
  fetchImpl: typeof fetch,
): Promise<NodeOdmIdleState | "gone"> {
  try {
    const response = await fetchImpl(`${NODEODM_URL}/task/${uuid}/info`);
    if (!response.ok) return "unknown";
    return taskInfoState(await response.json(), uuid);
  } catch {
    return "unknown";
  }
}

/**
 * Live shared NodeODM idle state. NodeODM 3.6.2 `/task/list` returns only
 * UUIDs, so each task is classified from `/task/:uuid/info`. Workspace
 * tasks.json is not consulted.
 */
export async function readSharedNodeOdmIdleState(
  fetchImpl: typeof fetch = fetch,
): Promise<NodeOdmIdleState> {
  try {
    const response = await fetchImpl(`${NODEODM_URL}/task/list`);
    if (!response.ok) return "unknown";
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return "unknown";
    let sawUnknown = false;
    for (const item of body) {
      const uuid = listedTaskUuid(item);
      if (uuid === null) return "unknown";
      const state = await readListedTaskState(uuid, fetchImpl);
      if (state === "busy") return "busy";
      if (state === "unknown") sawUnknown = true;
    }
    return sawUnknown ? "unknown" : "idle";
  } catch {
    return "unknown";
  }
}

async function readIdleState(): Promise<NodeOdmIdleState> {
  return readSharedNodeOdmIdleState();
}

async function composeUp(
  run: CommandRunner,
  forceRecreate: boolean,
  composeFile: string,
  overrideFile: string,
): Promise<void> {
  const args = ["up", "-d", "--remove-orphans"];
  if (forceRecreate) args.push("--force-recreate");
  try {
    await runCompose(run, composeArgs(args, composeFile, overrideFile));
  } catch (error) {
    throw new ComposeError("docker compose up failed", { cause: error });
  }
}

/** Fetch /info once. Throws HealthCheckError when the body is not the NodeODM info document. */
export async function fetchNodeOdmInfo(): Promise<NodeOdmInfo> {
  let response: Response;
  try {
    response = await fetch(`${NODEODM_URL}/info`);
  } catch (error) {
    throw new HealthCheckError(`GET ${NODEODM_URL}/info failed`, { cause: error });
  }
  if (!response.ok) {
    throw new HealthCheckError(`GET /info returned HTTP ${response.status}`);
  }
  const raw: unknown = await response.json();
  if (raw === null || typeof raw !== "object" || typeof (raw as { version?: unknown }).version !== "string") {
    throw new HealthCheckError("GET /info did not return a version string");
  }
  const queue = (raw as { taskQueueCount?: unknown }).taskQueueCount;
  return {
    version: (raw as { version: string }).version,
    taskQueueCount: typeof queue === "number" ? queue : 0,
    raw,
  };
}

export async function waitForNodeOdmHealthy(
  timeoutMs = 180_000,
  intervalMs = 2_000,
): Promise<NodeOdmInfo> {
  const started = Date.now();
  let last = "no response";
  while (Date.now() - started < timeoutMs) {
    try {
      return await fetchNodeOdmInfo();
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      await sleep(intervalMs);
    }
  }
  throw new HealthCheckError(
    `NodeODM health check timed out after ${timeoutMs}ms (${last}). GET ${NODEODM_URL}/info did not succeed.`,
  );
}

/**
 * Detect OrbStack, start it if needed, select the orbstack context, pull
 * nodeodm:3.6.2 for linux/arm64, and compose up. Recreates the container
 * when the per-job source bind is missing and no task is queued or running.
 * Recreates only the NodeODM container when its runtime bind is the previous
 * workspace and NodeODM is idle. Busy or unknown idle state defers recreation.
 */
export async function ensureNodeOdm(
  options: LifecycleOptions = {},
  control: EnsureNodeOdmControl = {},
): Promise<NodeOdmInfo> {
  const run = control.runCommand ?? runCommand;
  const runtimeDir = control.runtimeDir ?? RUNTIME_DIR;
  const composeFile = control.composeFile ?? COMPOSE_FILE;
  const overrideFile = control.composeOverride ?? COMPOSE_OVERRIDE;
  if (control.skipOrbStack !== true) {
    await ensureOrbStack(120_000, { runCommand: run, socketExists: control.socketExists });
    await ensureDockerContext(run);
  }
  if (control.skipImagePull !== true) await pullNodeOdmImage(run);
  if (!fs.existsSync(runtimeDir)) {
    throw new ComposeError(`runtime directory does not exist: ${runtimeDir}`);
  }

  const existing = await containerId(run, composeFile, overrideFile);
  let recreate = existing === null;
  let staleRuntime = false;
  if (existing !== null) {
    const mounts = await inspectMounts(run, existing);
    staleRuntime = runtimeMountsAreStale(mounts, runtimeDir);
    if (staleRuntime) recreate = true;
    else if (options.sourceDir !== undefined) recreate = !sourceBindReady(mounts, options.sourceDir);
  }
  const overrideChange = overrideWouldChange(overrideFile, options.sourceDir);
  if (existing !== null && (recreate || overrideChange)) {
    const idle = control.idleState !== undefined ? await control.idleState() : await readIdleState();
    if (idle !== "idle") {
      throw new ComposeError(
        staleRuntime
          ? STALE_MOUNT_DEFERRED_MESSAGE
          : "refusing to recreate the NodeODM container while a task is queued or running",
      );
    }
  }
  if (options.sourceDir !== undefined) writeOverride(options.sourceDir, runtimeDir, overrideFile);
  else clearOverride(overrideFile);
  await composeUp(run, recreate, composeFile, overrideFile);
  const info =
    control.waitHealthy !== undefined
      ? await control.waitHealthy()
      : await waitForNodeOdmHealthy(options.healthTimeoutMs, options.healthIntervalMs);
  const id = await containerId(run, composeFile, overrideFile);
  if (!id) throw new ComposeError("NodeODM container is not present");
  const link =
    control.readlinkTmp !== undefined
      ? await control.readlinkTmp()
      : (await run("docker", ["exec", id, "readlink", "/var/www/tmp"])).stdout.trim();
  if (link !== "/var/www/data/upload-tmp") {
    throw new ComposeError(
      `expected /var/www/tmp to point at /var/www/data/upload-tmp, got ${link || "(not a symlink)"}`,
    );
  }
  return info;
}

export async function stopNodeOdm(): Promise<void> {
  try {
    await runCompose(runCommand, ["compose", "-p", COMPOSE_PROJECT_NAME, "-f", COMPOSE_FILE, "stop", "nodeodm"]);
  } catch (error) {
    throw new ComposeError("docker compose stop failed", { cause: error });
  }
}

export async function downNodeOdm(): Promise<void> {
  try {
    await runCompose(runCommand, ["compose", "-p", COMPOSE_PROJECT_NAME, "-f", COMPOSE_FILE, "down", "--remove-orphans"]);
  } catch (error) {
    throw new ComposeError("docker compose down failed", { cause: error });
  }
}

export interface SafeShutdownControl {
  readonly idleState?: () => Promise<NodeOdmIdleState>;
  readonly otherInstanceRunning?: () => Promise<boolean>;
  readonly localJobActive?: () => boolean;
  readonly down?: () => Promise<void>;
}

export type SafeShutdownResult = "removed" | "left-running";

/**
 * Remove the shared NodeODM container only when the live task list is idle
 * and no other DroneTerrain app instance is open. Busy or unknown state
 * leaves the container running. Workspace tasks.json is ignored.
 */
export async function downNodeOdmIfSafe(control: SafeShutdownControl = {}): Promise<SafeShutdownResult> {
  if (control.localJobActive?.() === true) return "left-running";
  const otherInstance = control.otherInstanceRunning ?? otherDroneTerrainInstanceRunning;
  if (await otherInstance()) return "left-running";
  const idle = control.idleState !== undefined ? await control.idleState() : await readSharedNodeOdmIdleState();
  if (idle !== "idle") return "left-running";
  const down = control.down ?? downNodeOdm;
  await down();
  return "removed";
}

export function processListHasOtherAppInstance(lines: readonly string[], selfPid: number): boolean {
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const match = /^(\d+)\s+(.*)$/.exec(trimmed);
    if (match === null) continue;
    const pid = Number(match[1]);
    const command = match[2] ?? "";
    if (!Number.isFinite(pid) || pid === selfPid) continue;
    const isMain =
      command.includes("DroneTerrainApp.app/Contents/MacOS/DroneTerrainApp") ||
      (command.includes("Electron") && command.includes("bootstrap.cjs") && !command.includes("Helper"));
    if (isMain) return true;
  }
  return false;
}

async function otherDroneTerrainInstanceRunning(): Promise<boolean> {
  try {
    const result = await runCommand("/bin/ps", ["-ax", "-o", "pid=,command="]);
    return processListHasOtherAppInstance(result.stdout.split("\n"), process.pid);
  } catch {
    // If the process list cannot be read, leave the shared container running.
    return true;
  }
}

/** Stop the container and start it again. Does not remove the runtime bind. */
export async function restartNodeOdm(options: LifecycleOptions = {}): Promise<NodeOdmInfo> {
  await stopNodeOdm();
  return ensureNodeOdm(options);
}
