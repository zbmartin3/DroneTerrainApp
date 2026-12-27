import os from "node:os";
import path from "node:path";

import { defaultWorkspaceRoot } from "../../pipeline/src/legacy-paths.ts";

/**
 * App workspace root.
 * `DRONE_TERRAIN_WORKSPACE_ROOT` when it is set, otherwise
 * `~/Documents/AI Projects/DroneTerrainApp` from `os.homedir()`. The pipeline
 * constant is not used here, so the packaged app does not depend on a home
 * path baked into source.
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

export function workspaceRoot(): string {
  return resolveWorkspaceRoot(process.env.DRONE_TERRAIN_WORKSPACE_ROOT, os.homedir());
}

/** Chromium profile for this app. It stays under the workspace, not ~/Library. */
export function appDataDir(root = workspaceRoot()): string {
  return path.join(root, "runtime", "app-data");
}

export function jobsDir(root = workspaceRoot()): string {
  return path.join(root, "runtime", "jobs");
}
