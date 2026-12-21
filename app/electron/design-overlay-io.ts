import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  DESIGN_OVERLAY_FILENAME,
  emptyDesignOverlay,
  serializeDesignOverlay,
  validateDesignOverlay,
  type DesignOverlay,
} from "../shared/design-overlay.ts";
import { isListedJobName } from "./job-library.ts";

export class DesignOverlayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DesignOverlayError";
  }
}

export interface OverlayLoadResult {
  readonly overlay: DesignOverlay;
  readonly warning: string | null;
}

function nativeReal(file: string): string {
  return fs.realpathSync.native(file);
}

function contained(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

interface ResolvedJob {
  readonly jobsReal: string;
  readonly jobReal: string;
  readonly jobDir: string;
}

function resolveJob(jobsDir: string, jobId: string): ResolvedJob {
  if (!isListedJobName(jobsDir, jobId)) {
    throw new DesignOverlayError(jobId.length === 0 ? "Choose a saved model." : "That saved model is not in the job history.");
  }
  let jobsReal: string;
  try {
    jobsReal = nativeReal(jobsDir);
  } catch {
    throw new DesignOverlayError("That saved model could not be opened.");
  }
  const jobDir = path.join(jobsDir, jobId);
  let listed: fs.Stats;
  try {
    listed = fs.lstatSync(jobDir);
  } catch {
    throw new DesignOverlayError("That saved model is not in the job history.");
  }
  if (listed.isSymbolicLink() || !listed.isDirectory()) {
    throw new DesignOverlayError("That saved model could not be opened.");
  }
  let jobReal: string;
  try {
    jobReal = nativeReal(jobDir);
  } catch {
    throw new DesignOverlayError("That saved model could not be opened.");
  }
  if (path.relative(jobsReal, jobReal) !== jobId) {
    throw new DesignOverlayError("That saved model could not be opened.");
  }
  return { jobsReal, jobReal, jobDir };
}

function overlayFile(job: ResolvedJob): string {
  return path.join(job.jobDir, DESIGN_OVERLAY_FILENAME);
}

/**
 * `existsSync` follows the link, so a dangling symlink reports missing and a
 * later rename would replace it. `lstat` sees the link itself.
 */
function overlayListed(file: string): fs.Stats | null {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? (error as NodeJS.ErrnoException).code : undefined;
    if (code === "ENOENT") return null;
    throw error;
  }
}

function assertOverlayInside(file: string, job: ResolvedJob): void {
  let listed: fs.Stats;
  try {
    listed = fs.lstatSync(file);
  } catch {
    throw new DesignOverlayError("The design overlay could not be read.");
  }
  if (listed.isSymbolicLink() || !listed.isFile()) {
    throw new DesignOverlayError("The design overlay could not be read.");
  }
  let fileReal: string;
  try {
    fileReal = nativeReal(file);
  } catch {
    throw new DesignOverlayError("The design overlay could not be read.");
  }
  if (!contained(fileReal, job.jobReal) || !contained(fileReal, job.jobsReal)) {
    throw new DesignOverlayError("The design overlay could not be read.");
  }
}

/**
 * Load the overlay beside a job. A missing file is an empty overlay. A corrupt
 * or escaped file is reported and treated as empty so the viewer still opens.
 */
export function loadDesignOverlay(jobsDir: string, jobId: string): OverlayLoadResult {
  const job = resolveJob(jobsDir, jobId);
  const file = overlayFile(job);
  const listed = overlayListed(file);
  if (listed === null) {
    return { overlay: emptyDesignOverlay(jobId), warning: null };
  }
  if (listed.isSymbolicLink()) {
    return { overlay: emptyDesignOverlay(jobId), warning: "The design overlay could not be read." };
  }
  try {
    assertOverlayInside(file, job);
  } catch (error) {
    const message = error instanceof DesignOverlayError ? error.message : "The design overlay could not be read.";
    return { overlay: emptyDesignOverlay(jobId), warning: message };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { overlay: emptyDesignOverlay(jobId), warning: "The saved design objects could not be read." };
  }
  const validated = validateDesignOverlay(parsed, jobId);
  if (!validated.ok) {
    return { overlay: emptyDesignOverlay(jobId), warning: validated.message };
  }
  return { overlay: validated.value, warning: null };
}

function writeAtomic(file: string, contents: string, job: ResolvedJob): void {
  const listed = overlayListed(file);
  if (listed !== null) {
    if (listed.isSymbolicLink() || !listed.isFile() || listed.nlink !== 1) {
      throw new DesignOverlayError("The design overlay could not be saved.");
    }
  }
  const tmp = path.join(job.jobDir, `.design-overlay.${process.pid}.${randomBytes(8).toString("hex")}.tmp`);
  const fd = fs.openSync(tmp, "wx", 0o644);
  let closed = false;
  try {
    fs.writeFileSync(fd, contents);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    closed = true;
  } catch (error) {
    if (!closed) {
      try {
        fs.closeSync(fd);
      } catch {
        // The descriptor may already be closed.
      }
    }
    try {
      fs.unlinkSync(tmp);
    } catch {
      // The temp file may already be gone.
    }
    throw error;
  }
  try {
    const tmpReal = nativeReal(tmp);
    if (!contained(tmpReal, job.jobReal)) {
      throw new DesignOverlayError("The design overlay could not be saved.");
    }
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // Rename may already have moved the temp file.
    }
    throw error;
  }
  assertOverlayInside(file, job);
}

/**
 * Write the overlay atomically. model.glb and metadata.json are not opened
 * for writing.
 */
export function saveDesignOverlay(jobsDir: string, jobId: string, overlayValue: unknown): DesignOverlay {
  const job = resolveJob(jobsDir, jobId);
  const validated = validateDesignOverlay(overlayValue, jobId);
  if (!validated.ok) throw new DesignOverlayError(validated.message);
  writeAtomic(overlayFile(job), serializeDesignOverlay(validated.value), job);
  return validated.value;
}
