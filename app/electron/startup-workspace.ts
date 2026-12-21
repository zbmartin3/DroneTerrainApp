import os from "node:os";

import { resolveWorkspaceRoot } from "./workspace.ts";

/**
 * Resolve the workspace before the pipeline module loads.
 * A relative `DRONE_TERRAIN_WORKSPACE_ROOT` throws the same absolute-path
 * error as `workspaceRoot()`. Callers write that message to stderr and exit.
 */
export function startupWorkspaceFailure(
  envValue: string | undefined = process.env.DRONE_TERRAIN_WORKSPACE_ROOT,
  homeDir: string = os.homedir(),
): string | null {
  try {
    resolveWorkspaceRoot(envValue, homeDir);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
