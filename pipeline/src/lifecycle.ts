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

function composeArgs(extra: readonly string[]): string[] {
  const args = ["compose", "-p", COMPOSE_PROJECT_NAME, "-f", COMPOSE_FILE];
  if (fs.existsSync(COMPOSE_OVERRIDE)) args.push("-f", COMPOSE_OVERRIDE);
  args.push(...extra);
  return args;
}

function runCompose(args: readonly string[]): ReturnType<typeof runCommand> {
  return runCommand("docker", args, { env: composeProcessEnv() });
}

function writeOverride(sourceDir: string): void {
  const resolved = path.resolve(sourceDir);
  if (!path.isAbsolute(resolved)) {
    throw new ComposeError(`source_dir is not absolute: ${sourceDir}`);
  }
  const yaml = [
    "# Generated per job. Bind mount only. Not a named volume.",
    "services:",
    "  nodeodm:",
    "    volumes:",
    "      - type: bind",
    `        source: ${resolved}`,
    `        target: ${resolved}`,
    "        read_only: true",
    "",
  ].join("\n");
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  fs.writeFileSync(COMPOSE_OVERRIDE, yaml, "utf8");
}

function clearOverride(): void {
  if (fs.existsSync(COMPOSE_OVERRIDE)) fs.unlinkSync(COMPOSE_OVERRIDE);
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

export async function ensureDockerContext(): Promise<void> {
  try {
    await runCommand("docker", ["context", "use", DOCKER_CONTEXT]);
    const shown = await runCommand("docker", ["context", "show"]);
    const name = shown.stdout.trim();
    if (name !== DOCKER_CONTEXT) {
      throw new DockerContextError(`docker context is ${name}, expected ${DOCKER_CONTEXT}`);
    }
  } catch (error) {
    if (error instanceof DockerContextError) throw error;
    throw new DockerContextError("failed to select the orbstack docker context", { cause: error });
  }
}

export async function pullNodeOdmImage(): Promise<void> {
  try {
    await runCommand("docker", ["pull", "--platform", NODEODM_PLATFORM, NODEODM_IMAGE]);
  } catch (error) {
    throw new ImagePullError(`failed to pull ${NODEODM_IMAGE} for ${NODEODM_PLATFORM}`, {
      cause: error,
    });
  }
}

async function containerId(): Promise<string | null> {
  try {
    const result = await runCompose(composeArgs(["ps", "-aq", "nodeodm"]));
    const id = result.stdout.trim().split("\n").filter(Boolean)[0];
    return id ?? null;
  } catch {
    return null;
  }
}

export async function nodeOdmContainerId(): Promise<string> {
  const id = await containerId();
  if (!id) throw new ComposeError("NodeODM container is not present");
  return id;
}

async function inspectMounts(id: string): Promise<MountInfo[]> {
  const result = await runCommand("docker", ["inspect", id, "--format", "{{json .Mounts}}"]);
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

async function tasksBusy(): Promise<boolean> {
  try {
    const response = await fetch(`${NODEODM_URL}/task/list`);
    if (!response.ok) return false;
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return false;
    return body.some((item) => {
      if (item === null || typeof item !== "object") return false;
      const status = (item as { status?: { code?: number } }).status;
      return status?.code === 10 || status?.code === 20;
    });
  } catch {
    return false;
  }
}

async function composeUp(forceRecreate: boolean): Promise<void> {
  const args = ["up", "-d", "--remove-orphans"];
  if (forceRecreate) args.push("--force-recreate");
  try {
    await runCompose(composeArgs(args));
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
 */
export async function ensureNodeOdm(options: LifecycleOptions = {}): Promise<NodeOdmInfo> {
  await ensureOrbStack();
  await ensureDockerContext();
  await pullNodeOdmImage();
  if (!fs.existsSync(RUNTIME_DIR)) {
    throw new ComposeError(`runtime directory does not exist: ${RUNTIME_DIR}`);
  }
  if (options.sourceDir !== undefined) writeOverride(options.sourceDir);
  else clearOverride();

  const existing = await containerId();
  let recreate = existing === null;
  if (existing !== null && options.sourceDir !== undefined) {
    const mounts = await inspectMounts(existing);
    recreate = !sourceBindReady(mounts, options.sourceDir);
  }
  if (recreate && existing !== null && (await tasksBusy())) {
    throw new ComposeError(
      "refusing to recreate the NodeODM container while a task is queued or running",
    );
  }
  await composeUp(recreate);
  const info = await waitForNodeOdmHealthy(options.healthTimeoutMs, options.healthIntervalMs);
  const id = await nodeOdmContainerId();
  const link = await runCommand("docker", ["exec", id, "readlink", "/var/www/tmp"]);
  if (link.stdout.trim() !== "/var/www/data/upload-tmp") {
    throw new ComposeError(
      `expected /var/www/tmp to point at /var/www/data/upload-tmp, got ${link.stdout.trim() || "(not a symlink)"}`,
    );
  }
  return info;
}

export async function stopNodeOdm(): Promise<void> {
  try {
    await runCompose(["compose", "-p", COMPOSE_PROJECT_NAME, "-f", COMPOSE_FILE, "stop", "nodeodm"]);
  } catch (error) {
    throw new ComposeError("docker compose stop failed", { cause: error });
  }
}

export async function downNodeOdm(): Promise<void> {
  try {
    await runCompose(["compose", "-p", COMPOSE_PROJECT_NAME, "-f", COMPOSE_FILE, "down", "--remove-orphans"]);
  } catch (error) {
    throw new ComposeError("docker compose down failed", { cause: error });
  }
}

/** Stop the container and start it again. Does not remove the runtime bind. */
export async function restartNodeOdm(options: LifecycleOptions = {}): Promise<NodeOdmInfo> {
  await stopNodeOdm();
  return ensureNodeOdm(options);
}
