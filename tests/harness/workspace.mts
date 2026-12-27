import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Workspace root for the M0 harness.
 * `DRONE_TERRAIN_WORKSPACE_ROOT` when it is set, otherwise
 * `~/Documents/AI Projects/DroneTerrainApp` from `os.homedir()`. Logs and fixtures live
 * here, outside the git repo.
 */
export function resolveWorkspaceRoot(envValue: string | undefined, homeDir: string): string {
  if (envValue !== undefined && envValue.trim().length > 0) return path.resolve(envValue);
  return path.join(homeDir, "Documents", "AI Projects", "DroneTerrainApp");
}

export const WORKSPACE_ROOT = resolveWorkspaceRoot(
  process.env.DRONE_TERRAIN_WORKSPACE_ROOT,
  os.homedir(),
);

export const DEV_SAMPLE_DIR = path.join(WORKSPACE_ROOT, "fixtures", "dev_sample");
export const SCALE_FLIGHT_DIR = path.join(WORKSPACE_ROOT, "fixtures", "scale_flight");
export const LOG_DIR = path.join(WORKSPACE_ROOT, "logs", "m0-qa");
export const PREFLIGHT_LOG = path.join(LOG_DIR, "preflight.json");
export const FINGERPRINT_LOG = path.join(LOG_DIR, "fixture-fingerprint.json");
export const NOTES_LOG = path.join(LOG_DIR, "m0-notes.json");

/** Job-data bind source declared in pipeline/compose.yaml after interpolation. */
export const RUNTIME_BIND_SOURCE = path.join(WORKSPACE_ROOT, "runtime");

/** Compose interpolation token for the workspace root. */
export const COMPOSE_WORKSPACE_TOKEN = "${DRONE_TERRAIN_WORKSPACE_ROOT}";

const NEGATIVE_LOG_DIR = path.join(WORKSPACE_ROOT, "logs", "qa", "negative");

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** This checkout. Harness modules live in tests/harness/. */
export const REPO_ROOT = path.resolve(HERE, "../..");
export const COMPOSE_FILE = path.join(REPO_ROOT, "pipeline", "compose.yaml");

/**
 * Resolve `target` and refuse anything outside the workspace root.
 * `logs/qa/negative/` is refused even though it is inside the workspace:
 * M0 must not create that directory.
 */
export function resolveInsideWorkspace(target: string): string {
  const root = path.resolve(WORKSPACE_ROOT);
  const resolved = path.resolve(target);
  const relative = path.relative(root, resolved);
  const escapes = relative === "" || relative.startsWith("..") || path.isAbsolute(relative);
  if (escapes) {
    throw new Error(`refusing to write outside ${root}: ${resolved}`);
  }
  const negative = path.resolve(NEGATIVE_LOG_DIR);
  if (resolved === negative || resolved.startsWith(negative + path.sep)) {
    throw new Error(`refusing to create ${negative}`);
  }
  return resolved;
}

/** Write a text file under the workspace. Rejects binary payloads. */
export function safeWriteFile(target: string, data: string): string {
  const resolved = resolveInsideWorkspace(target);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, data, { encoding: "utf8", flag: "w" });
  return resolved;
}

/** DJI_0035.JPG through DJI_0054.JPG, inclusive. */
export function expectedDevSampleNames(): readonly string[] {
  const names: string[] = [];
  for (let index = 35; index <= 54; index += 1) {
    names.push(`DJI_${index.toString().padStart(4, "0")}.JPG`);
  }
  return names;
}
