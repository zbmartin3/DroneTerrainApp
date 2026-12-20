import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";

import { isListedJobName } from "./job-library.ts";

export interface ExportRequest {
  readonly jobsDir: string;
  readonly workspaceRoot: string;
  readonly jobId: string;
  readonly destinationDir: string;
  /** Replace model.glb or orthomosaic.tif that are already in the destination. */
  readonly overwrite?: boolean;
}

export interface ExportResult {
  readonly modelPath: string;
  readonly orthomosaicPath: string | null;
  readonly modelSha256: string;
  readonly orthomosaicSha256: string | null;
}

export class ExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportError";
  }
}

/** The destination already has a model or an orthomosaic. The dialog must confirm. */
export class ExportConfirmError extends ExportError {
  constructor() {
    super("This folder already has a terrain model or an orthomosaic.");
    this.name = "ExportConfirmError";
  }
}

/** Cancel is the default and the escape button. Replace is an explicit choice. */
export const EXPORT_OVERWRITE_BUTTONS = ["Replace existing files", "Cancel"] as const;
export const EXPORT_OVERWRITE_CONFIRM_INDEX = 0;
export const EXPORT_OVERWRITE_CANCEL_INDEX = 1;

export function exportOverwriteConfirmed(responseIndex: number): boolean {
  return responseIndex === EXPORT_OVERWRITE_CONFIRM_INDEX;
}

function sameOrInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function realPath(file: string): string {
  return fs.realpathSync(file);
}

function assertDestination(destinationDir: string, workspaceRoot: string): string {
  if (typeof destinationDir !== "string" || !path.isAbsolute(destinationDir) || destinationDir.includes("\0")) {
    throw new ExportError("Choose a folder on this Mac.");
  }
  let destination: string;
  let workspace: string;
  try {
    if (!fs.statSync(destinationDir).isDirectory()) throw new ExportError("Choose a folder, not a file.");
    destination = realPath(destinationDir);
    workspace = realPath(workspaceRoot);
  } catch (error) {
    if (error instanceof ExportError) throw error;
    throw new ExportError("That folder can't be used. Choose another folder on this Mac.");
  }
  if (!sameOrInside(destination, workspace)) {
    throw new ExportError("Choose a folder inside the DroneTerrainApp workspace.");
  }
  const fixtures = path.join(workspace, "fixtures");
  if (fs.existsSync(fixtures) && sameOrInside(destination, realPath(fixtures))) {
    throw new ExportError("The photo library can't be the export folder. Choose a different folder.");
  }
  return destination;
}

function refuseRuntime(destination: string, workspace: string): void {
  const runtimeDir = path.join(workspace, "runtime");
  if (!fs.existsSync(runtimeDir)) return;
  if (sameOrInside(destination, realPath(runtimeDir))) {
    throw new ExportError(
      "Saved models and app data can't be the export folder. Choose a folder outside the runtime directory.",
    );
  }
}

function assertOutput(output: string, destination: string, workspace: string): void {
  const fixtures = path.join(workspace, "fixtures");
  const fixturesReal = fs.existsSync(fixtures) ? realPath(fixtures) : null;
  if (!fs.existsSync(output)) return;
  const landed = realPath(output);
  const runtimeDir = path.join(workspace, "runtime");
  if (fs.existsSync(runtimeDir) && sameOrInside(landed, realPath(runtimeDir))) {
    throw new ExportError(
      "Saved models and app data can't be the export folder. Choose a folder outside the runtime directory.",
    );
  }
  if (!sameOrInside(landed, destination) || (fixturesReal !== null && sameOrInside(landed, fixturesReal))) {
    throw new ExportError("The export folder can't be used. Choose a folder outside the photo library.");
  }
}

function outputExists(output: string): boolean {
  try {
    fs.lstatSync(output);
    return true;
  } catch {
    return false;
  }
}

function removeFileEntry(file: string): void {
  try {
    const listed = fs.lstatSync(file);
    if (listed.isSymbolicLink() || listed.isFile()) fs.unlinkSync(file);
  } catch {
    // The entry is already gone.
  }
}

function assertLanded(file: string, destination: string, workspace: string): void {
  let listed: fs.Stats;
  try {
    listed = fs.lstatSync(file);
  } catch {
    throw new ExportError("The terrain model could not be exported.");
  }
  if (listed.isSymbolicLink() || !listed.isFile()) {
    throw new ExportError("The export folder can't be used. Choose a folder outside the photo library.");
  }
  assertOutput(file, destination, workspace);
}

function sha256NoFollow(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let fd: number;
    try {
      fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    } catch (error) {
      reject(error instanceof Error ? error : new Error("unreadable export"));
      return;
    }
    const hash = createHash("sha256");
    const stream = fs.createReadStream("", { fd, autoClose: true });
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/** Write a new file with O_EXCL. Callers rename it onto the final name. */
async function writeExclusive(sourceReal: string, temp: string): Promise<void> {
  const inFd = fs.openSync(sourceReal, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  let outFd: number | null = null;
  try {
    outFd = fs.openSync(temp, "wx", 0o644);
    await pipeline(
      fs.createReadStream("", { fd: inFd, autoClose: false }),
      fs.createWriteStream("", { fd: outFd, autoClose: false }),
    );
  } finally {
    try {
      fs.closeSync(inFd);
    } catch {
      // The descriptor is already closed.
    }
    if (outFd !== null) {
      try {
        fs.closeSync(outFd);
      } catch {
        // The descriptor is already closed.
      }
    }
  }
}

/**
 * Copy without following a symlink at the destination. The bytes land in a
 * new O_EXCL file in that folder, then rename replaces the directory entry.
 * rename does not follow a symlink, so the symlink's target is not written.
 */
async function copyIdentical(
  source: string,
  output: string,
  destination: string,
  workspace: string,
  overwrite: boolean,
): Promise<string> {
  assertOutput(output, destination, workspace);
  const temp = path.join(destination, `.${path.basename(output)}.${process.pid}.${randomBytes(6).toString("hex")}.partial`);
  let published = false;
  try {
    const sourceReal = fs.realpathSync(source);
    const sourceStat = fs.lstatSync(sourceReal);
    if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
      throw new ExportError("That saved model could not be exported.");
    }
    await writeExclusive(sourceReal, temp);
    assertLanded(temp, destination, workspace);
    if (outputExists(output) && !overwrite) throw new ExportConfirmError();
    fs.renameSync(temp, output);
    published = true;
    assertLanded(output, destination, workspace);
    const [sourceHash, outputHash] = await Promise.all([sha256NoFollow(sourceReal), sha256NoFollow(output)]);
    if (sourceHash !== outputHash) {
      removeFileEntry(output);
      throw new ExportError("The exported file did not match the original. Nothing was kept.");
    }
    return sourceHash;
  } catch (error) {
    fs.rmSync(temp, { force: true });
    if (published && !(error instanceof ExportConfirmError)) removeFileEntry(output);
    if (error instanceof ExportError) throw error;
    throw new ExportError("The terrain model could not be exported.");
  }
}

function refuseOwnFolder(destination: string, jobDir: string): void {
  let jobReal: string;
  try {
    jobReal = realPath(jobDir);
  } catch {
    throw new ExportError("That saved model could not be exported.");
  }
  if (sameOrInside(destination, jobReal)) {
    throw new ExportError("That folder is this model's own folder. Choose a different folder.");
  }
}

/** Copy the job's glb and orthomosaic without decoding them. */
export async function exportJobFiles(request: ExportRequest): Promise<ExportResult> {
  if (!isListedJobName(request.jobsDir, request.jobId)) throw new ExportError("Choose a saved model.");
  const destination = assertDestination(request.destinationDir, request.workspaceRoot);
  const workspace = realPath(request.workspaceRoot);
  const jobDir = path.join(request.jobsDir, request.jobId);
  refuseOwnFolder(destination, jobDir);
  refuseRuntime(destination, workspace);
  const modelSource = path.join(jobDir, "model.glb");
  if (!fs.existsSync(modelSource) || !sameOrInside(realPath(modelSource), realPath(jobDir))) {
    throw new ExportError("That saved model could not be exported.");
  }
  const orthoSource = path.join(jobDir, "orthomosaic.tif");
  const copyOrtho = fs.existsSync(orthoSource) && sameOrInside(realPath(orthoSource), realPath(jobDir));
  const modelPath = path.join(destination, "model.glb");
  const orthomosaicPath = copyOrtho ? path.join(destination, "orthomosaic.tif") : null;
  assertOutput(modelPath, destination, workspace);
  if (orthomosaicPath !== null) assertOutput(orthomosaicPath, destination, workspace);
  const occupied = [modelPath, orthomosaicPath].filter((file): file is string => file !== null && fs.existsSync(file));
  if (occupied.length > 0 && request.overwrite !== true) {
    throw new ExportConfirmError();
  }
  const overwrite = request.overwrite === true;
  const modelSha256 = await copyIdentical(modelSource, modelPath, destination, workspace, overwrite);
  const orthomosaicSha256 =
    orthomosaicPath === null ? null : await copyIdentical(orthoSource, orthomosaicPath, destination, workspace, overwrite);
  return { modelPath, orthomosaicPath, modelSha256, orthomosaicSha256 };
}
