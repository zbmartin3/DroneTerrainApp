import os from "node:os";
import path from "node:path";

/**
 * App workspace root.
 * `DRONE_TERRAIN_WORKSPACE_ROOT` when it is set, otherwise
 * `~/Documents/DroneTerrainApp` from `os.homedir()`. The pipeline constant is
 * not used here, so the packaged app does not depend on a home path baked
 * into source.
 */
export function resolveWorkspaceRoot(envValue: string | undefined, homeDir: string): string {
  if (envValue !== undefined && envValue.trim().length > 0) return path.resolve(envValue);
  return path.join(homeDir, "Documents", "DroneTerrainApp");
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
