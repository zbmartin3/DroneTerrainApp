import fs from "node:fs";
import path from "node:path";

import { isJobId } from "../shared/job-id.ts";

export type ResolvedModel =
  | { readonly ok: true; readonly file: string }
  | { readonly ok: false; readonly status: number };

function realInside(file: string, parent: string): boolean {
  let fileReal: string;
  let parentReal: string;
  try {
    fileReal = fs.realpathSync(file);
    parentReal = fs.realpathSync(parent);
  } catch {
    return false;
  }
  const relative = path.relative(parentReal, fileReal);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * Map `terrain://jobs/<jobId>/model.glb` to that job's model file.
 * Anything that escapes the jobs directory, including a symlink, is rejected.
 */
export function resolveTerrainModel(jobsDir: string, requestUrl: string): ResolvedModel {
  const raw = requestUrl.toLowerCase();
  if (requestUrl.includes("..") || requestUrl.includes("\\") || requestUrl.includes("\0") || raw.includes("%2e%2e")) {
    return { ok: false, status: 400 };
  }
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return { ok: false, status: 400 };
  }
  if (url.protocol !== "terrain:" || url.hostname !== "jobs") return { ok: false, status: 404 };
  let pathname = url.pathname;
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return { ok: false, status: 400 };
  }
  if (pathname.includes("..") || pathname.includes("\\") || pathname.includes("\0")) {
    return { ok: false, status: 400 };
  }
  const parts = pathname.split("/").filter((part) => part.length > 0);
  if (parts.length !== 2 || parts[1] !== "model.glb") return { ok: false, status: 404 };
  const jobId = parts[0] ?? "";
  if (!isJobId(jobId)) return { ok: false, status: 404 };
  const file = path.join(jobsDir, jobId, "model.glb");
  let listed: fs.Stats;
  try {
    listed = fs.lstatSync(file);
  } catch {
    return { ok: false, status: 404 };
  }
  if (!listed.isFile() && !listed.isSymbolicLink()) return { ok: false, status: 404 };
  if (!realInside(file, path.join(jobsDir, jobId))) return { ok: false, status: 404 };
  return { ok: true, file: fs.realpathSync(file) };
}
