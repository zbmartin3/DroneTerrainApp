import os from "node:os";
import path from "node:path";

import type { JobMetadata } from "./metadata.ts";

/** Previous default workspace, before the project moved under Documents/AI Projects. */
export function legacyWorkspaceRoot(homeDir: string = os.homedir()): string {
  return path.join(homeDir, "Documents", "DroneTerrainApp");
}

export function defaultWorkspaceRoot(homeDir: string = os.homedir()): string {
  return path.join(homeDir, "Documents", "AI Projects", "DroneTerrainApp");
}

function normalizeAbsolute(value: string): string {
  return path.resolve(value);
}

/**
 * True when `candidate` is `root` or a descendant of `root`.
 * Boundary-aware: `/.../DroneTerrainAppBackup` is not inside `/.../DroneTerrainApp`.
 */
export function isSameOrInside(candidate: string, root: string): boolean {
  const resolvedCandidate = normalizeAbsolute(candidate);
  const resolvedRoot = normalizeAbsolute(root);
  if (resolvedCandidate === resolvedRoot) return true;
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * Map a stored absolute path from the old workspace root onto `currentRoot`.
 * Unrelated paths, including a photo folder outside the project, stay unchanged.
 */
export function remapLegacyWorkspacePath(
  storedPath: string,
  currentRoot: string,
  homeDir: string = os.homedir(),
): string {
  if (typeof storedPath !== "string" || storedPath.length === 0 || storedPath.includes("\0")) {
    return storedPath;
  }
  if (!path.isAbsolute(storedPath)) return storedPath;
  const legacyRoot = legacyWorkspaceRoot(homeDir);
  const resolvedStored = normalizeAbsolute(storedPath);
  const resolvedLegacy = normalizeAbsolute(legacyRoot);
  const resolvedCurrent = normalizeAbsolute(currentRoot);
  if (resolvedLegacy === resolvedCurrent) return storedPath;
  if (!isSameOrInside(resolvedStored, resolvedLegacy)) return storedPath;
  if (resolvedStored === resolvedLegacy) return resolvedCurrent;
  const relative = path.relative(resolvedLegacy, resolvedStored);
  return path.join(resolvedCurrent, relative);
}

/** Remap metadata path fields in memory. Does not write metadata.json. */
export function remapJobMetadataPaths(
  metadata: JobMetadata,
  currentRoot: string,
  homeDir: string = os.homedir(),
): JobMetadata {
  return {
    ...metadata,
    source_dir: remapLegacyWorkspacePath(metadata.source_dir, currentRoot, homeDir),
    model_path: remapLegacyWorkspacePath(metadata.model_path, currentRoot, homeDir),
    orthomosaic_path:
      metadata.orthomosaic_path === null
        ? null
        : remapLegacyWorkspacePath(metadata.orthomosaic_path, currentRoot, homeDir),
  };
}
