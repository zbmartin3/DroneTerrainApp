import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Workspace root locked in CONTRACT.json. */
export const WORKSPACE_ROOT = "/Users/zmartin/Documents/DroneTerrainApp";

export const RUNTIME_DIR = path.join(WORKSPACE_ROOT, "runtime");
export const JOBS_DIR = path.join(RUNTIME_DIR, "jobs");
export const LOG_DIR = path.join(WORKSPACE_ROOT, "logs", "m1");

/** Compose override for the per-job read-only source bind. Outside git. */
export const COMPOSE_OVERRIDE = path.join(RUNTIME_DIR, "compose.job-bind.yaml");

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const COMPOSE_FILE = path.resolve(HERE, "../compose.yaml");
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
