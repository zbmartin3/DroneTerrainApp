import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { isJobId } from "../shared/job-id.ts";

export interface ExportRequest {
  readonly jobsDir: string;
  readonly workspaceRoot: string;
  readonly jobId: string;
  readonly destinationDir: string;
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

function sameOrInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function realPath(file: string): string {
  return fs.realpathSync(file);
}

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(file);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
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

function assertOutput(output: string, destination: string, workspace: string): void {
  const fixtures = path.join(workspace, "fixtures");
  const fixturesReal = fs.existsSync(fixtures) ? realPath(fixtures) : null;
  if (!fs.existsSync(output)) return;
  const landed = realPath(output);
  if (!sameOrInside(landed, destination) || (fixturesReal !== null && sameOrInside(landed, fixturesReal))) {
    throw new ExportError("The export folder can't be used. Choose a folder outside the photo library.");
  }
}

async function copyIdentical(source: string, output: string, destination: string, workspace: string): Promise<string> {
  assertOutput(output, destination, workspace);
  fs.copyFileSync(source, output);
  const [sourceHash, outputHash] = await Promise.all([sha256(source), sha256(output)]);
  if (sourceHash !== outputHash) {
    fs.rmSync(output, { force: true });
    throw new ExportError("The exported file did not match the original. Nothing was kept.");
  }
  return sourceHash;
}

/** Copy the job's glb and orthomosaic without decoding them. */
export async function exportJobFiles(request: ExportRequest): Promise<ExportResult> {
  if (!isJobId(request.jobId)) throw new ExportError("Choose a saved model.");
  const destination = assertDestination(request.destinationDir, request.workspaceRoot);
  const workspace = realPath(request.workspaceRoot);
  const jobDir = path.join(request.jobsDir, request.jobId);
  const modelSource = path.join(jobDir, "model.glb");
  if (!fs.existsSync(modelSource) || !sameOrInside(realPath(modelSource), realPath(jobDir))) {
    throw new ExportError("That saved model could not be exported.");
  }
  const modelPath = path.join(destination, "model.glb");
  const modelSha256 = await copyIdentical(modelSource, modelPath, destination, workspace);
  const orthoSource = path.join(jobDir, "orthomosaic.tif");
  let orthomosaicPath: string | null = null;
  let orthomosaicSha256: string | null = null;
  if (fs.existsSync(orthoSource) && sameOrInside(realPath(orthoSource), realPath(jobDir))) {
    orthomosaicPath = path.join(destination, "orthomosaic.tif");
    orthomosaicSha256 = await copyIdentical(orthoSource, orthomosaicPath, destination, workspace);
  }
  return { modelPath, orthomosaicPath, modelSha256, orthomosaicSha256 };
}
