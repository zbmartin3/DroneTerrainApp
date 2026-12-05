import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { ExportError, exportJobFiles } from "../electron/export-job.ts";
import { workspaceRoot } from "../electron/workspace.ts";

const id = "33333333-3333-4333-8333-333333333333";

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "m3");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "export-"));
}

function writeJob(jobs: string): { model: Buffer; ortho: Buffer } {
  const dir = path.join(jobs, id);
  fs.mkdirSync(dir, { recursive: true });
  const model = Buffer.from("glb-bytes-not-reencoded");
  const ortho = Buffer.from("tif-bytes-not-reencoded");
  fs.writeFileSync(path.join(dir, "model.glb"), model);
  fs.writeFileSync(path.join(dir, "orthomosaic.tif"), ortho);
  return { model, ortho };
}

function sha(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

test("export copies the glb and orthomosaic byte for byte", async () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    const dest = path.join(root, "exports", "flight");
    fs.mkdirSync(dest, { recursive: true });
    const originals = writeJob(jobs);
    const result = await exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: dest });
    assert.equal(fs.readFileSync(result.modelPath).equals(originals.model), true);
    assert.equal(result.orthomosaicPath !== null && fs.readFileSync(result.orthomosaicPath).equals(originals.ortho), true);
    assert.equal(result.modelSha256, sha(path.join(jobs, id, "model.glb")));
    assert.equal(result.orthomosaicSha256, sha(path.join(jobs, id, "orthomosaic.tif")));
    assert.equal(result.modelSha256, sha(result.modelPath));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("export refuses the photo library and a path outside the workspace", async () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    const fixtures = path.join(root, "fixtures", "dev_sample");
    fs.mkdirSync(fixtures, { recursive: true });
    writeJob(jobs);
    const before = fs.readdirSync(fixtures);
    await assert.rejects(
      exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: fixtures }),
      (error: unknown) => error instanceof ExportError && /photo library/.test(error.message),
    );
    assert.deepEqual(fs.readdirSync(fixtures), before);
    const outside = fs.mkdtempSync(path.join(workspaceRoot(), "logs", "m3", "outside-"));
    try {
      await assert.rejects(
        exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: outside }),
        /workspace/,
      );
      assert.equal(fs.existsSync(path.join(outside, "model.glb")), false);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a symlink from the export folder into the photo library is not followed", async () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    const fixtures = path.join(root, "fixtures");
    const dest = path.join(root, "exports");
    fs.mkdirSync(fixtures, { recursive: true });
    fs.mkdirSync(dest, { recursive: true });
    writeJob(jobs);
    const leaked = path.join(fixtures, "leaked.glb");
    fs.writeFileSync(leaked, "original");
    fs.symlinkSync(leaked, path.join(dest, "model.glb"));
    await assert.rejects(
      exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: dest }),
      /photo library/,
    );
    assert.equal(fs.readFileSync(leaked).toString(), "original");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
