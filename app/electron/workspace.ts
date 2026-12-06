import path from "node:path";

import { WORKSPACE_ROOT as PIPELINE_WORKSPACE_ROOT } from "../../pipeline/src/paths.ts";

/** App workspace root. One setting: DRONE_TERRAIN_WORKSPACE_ROOT, otherwise the pipeline constant. */
export function workspaceRoot(): string {
  const configured = process.env.DRONE_TERRAIN_WORKSPACE_ROOT;
  if (configured !== undefined && configured.trim().length > 0) {
    return path.resolve(configured);
  }
  return PIPELINE_WORKSPACE_ROOT;
}

/** Chromium profile for this app. It stays under the workspace, not ~/Library. */
export function appDataDir(root = workspaceRoot()): string {
  return path.join(root, "runtime", "app-data");
}
