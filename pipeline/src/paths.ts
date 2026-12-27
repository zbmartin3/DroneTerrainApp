import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defaultWorkspaceRoot } from "./legacy-paths.ts";
import { withFinderToolPath } from "./tool-path.ts";

/**
 * Pipeline workspace root.
 * `DRONE_TERRAIN_WORKSPACE_ROOT` when it is set, otherwise
 * `~/Documents/AI Projects/DroneTerrainApp` from `os.homedir()`. Matches
 * `app/electron/workspace.ts` so the packaged app and the pipeline share
 * one host directory without a home path baked into source.
 * A non-empty relative value is rejected: `path.resolve` would otherwise
 * depend on the process working directory.
 */
export function resolveWorkspaceRoot(envValue: string | undefined, homeDir: string): string {
  if (envValue !== undefined && envValue.trim().length > 0) {
    const trimmed = envValue.trim();
    if (!path.isAbsolute(trimmed)) {
      throw new Error(
        `DRONE_TERRAIN_WORKSPACE_ROOT must be an absolute path; relative values are rejected because they would resolve against the process working directory (got ${JSON.stringify(envValue)})`,
      );
    }
    return path.resolve(trimmed);
  }
  return defaultWorkspaceRoot(homeDir);
}

export const WORKSPACE_ROOT = resolveWorkspaceRoot(
  process.env.DRONE_TERRAIN_WORKSPACE_ROOT,
  os.homedir(),
);

export const RUNTIME_DIR = path.join(WORKSPACE_ROOT, "runtime");
export const JOBS_DIR = path.join(RUNTIME_DIR, "jobs");
export const LOG_DIR = path.join(WORKSPACE_ROOT, "logs", "m1");

/** Compose override for the per-job read-only source bind. Outside git. */
export const COMPOSE_OVERRIDE = path.join(RUNTIME_DIR, "compose.job-bind.yaml");

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const COMPOSE_FILE = path.resolve(HERE, "../compose.yaml");
/**
 * Fixed Compose project name. Must match `name:` in compose.yaml so the
 * packaged app and the CLI share one NodeODM container. Lifecycle also
 * passes `-p` on every compose call.
 */
export const COMPOSE_PROJECT_NAME = "droneterrain";
export const REPO_ROOT = path.resolve(HERE, "../..");

export const NODEODM_IMAGE = "opendronemap/nodeodm:3.6.2";
export const NODEODM_PLATFORM = "linux/arm64";
export const NODEODM_URL = "http://127.0.0.1:3000";
export const DOCKER_CONTEXT = "orbstack";
export const DOCKER_SOCKET = path.join(os.homedir(), ".orbstack", "run", "docker.sock");

/** NodeODM project data inside the container. Bind-mounted from RUNTIME_DIR. */
export const CONTAINER_DATA = "/var/www/data";
/** Upload scratch. The entrypoint symlinks this to CONTAINER_DATA/upload-tmp. */
export const CONTAINER_TMP = "/var/www/tmp";

/**
 * Environment for `docker compose`. Always sets the resolved absolute
 * workspace root so compose.yaml interpolation bind-mounts that exact path.
 * PATH includes Finder-safe OrbStack and Homebrew locations.
 */
export function composeProcessEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return withFinderToolPath({ ...base, DRONE_TERRAIN_WORKSPACE_ROOT: WORKSPACE_ROOT });
}
