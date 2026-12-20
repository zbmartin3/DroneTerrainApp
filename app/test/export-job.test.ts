import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  EXPORT_OVERWRITE_BUTTONS,
  EXPORT_OVERWRITE_CANCEL_INDEX,
  EXPORT_OVERWRITE_CONFIRM_INDEX,
  ExportConfirmError,
  ExportError,
  exportJobFiles,
  exportOverwriteConfirmed,
} from "../electron/export-job.ts";
import { workspaceRoot } from "../electron/workspace.ts";

const id = "33333333-3333-4333-8333-333333333333";
const otherId = "44444444-4444-4444-8444-444444444444";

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

test("an uppercase job id does not export the lowercase job", async () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    const dest = path.join(root, "exports", "flight");
    fs.mkdirSync(dest, { recursive: true });
    const lettered = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    fs.mkdirSync(path.join(jobs, lettered), { recursive: true });
    fs.writeFileSync(path.join(jobs, lettered, "model.glb"), "glb-bytes");
    await assert.rejects(
      exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: lettered.toUpperCase(), destinationDir: dest }),
      (error: unknown) => error instanceof ExportError,
    );
    assert.equal(fs.existsSync(path.join(jobs, lettered, "model.glb")), true);
    assert.deepEqual(fs.readdirSync(dest), []);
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

function writeNamedJob(jobs: string, jobId: string, modelText: string, orthoText: string): void {
  const dir = path.join(jobs, jobId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "model.glb"), modelText);
  fs.writeFileSync(path.join(dir, "orthomosaic.tif"), orthoText);
}

test("export refuses another job, the model's own folder, and any runtime path", async () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    writeNamedJob(jobs, id, "model-a", "ortho-a");
    writeNamedJob(jobs, otherId, "model-b", "ortho-b");
    const otherModel = path.join(jobs, otherId, "model.glb");
    const otherOrtho = path.join(jobs, otherId, "orthomosaic.tif");
    const beforeModel = sha(otherModel);
    const beforeOrtho = sha(otherOrtho);
    await assert.rejects(
      exportJobFiles({
        jobsDir: jobs,
        workspaceRoot: root,
        jobId: id,
        destinationDir: path.join(jobs, otherId),
        overwrite: true,
      }),
      (error: unknown) => error instanceof ExportError && /runtime directory/.test(error.message),
    );
    assert.equal(sha(otherModel), beforeModel);
    assert.equal(sha(otherOrtho), beforeOrtho);
    assert.equal(fs.readFileSync(otherModel).toString(), "model-b");

    await assert.rejects(
      exportJobFiles({
        jobsDir: jobs,
        workspaceRoot: root,
        jobId: id,
        destinationDir: path.join(jobs, id),
        overwrite: true,
      }),
      (error: unknown) => error instanceof ExportError && /own folder/.test(error.message) && !(error instanceof ExportConfirmError),
    );
    assert.equal(fs.readFileSync(path.join(jobs, id, "model.glb")).toString(), "model-a");

    const appData = path.join(root, "runtime", "app-data", "nested");
    fs.mkdirSync(appData, { recursive: true });
    await assert.rejects(
      exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: appData, overwrite: true }),
      /runtime directory/,
    );
    await assert.rejects(
      exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: path.join(root, "runtime"), overwrite: true }),
      /runtime directory/,
    );
    const linked = path.join(root, "exports-link");
    fs.symlinkSync(path.join(jobs, otherId), linked);
    await assert.rejects(
      exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: linked, overwrite: true }),
      /runtime directory/,
    );
    assert.equal(sha(otherModel), beforeModel);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an existing model is kept until replace is confirmed, and cancel leaves it", async () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    const dest = path.join(root, "exports");
    fs.mkdirSync(dest, { recursive: true });
    writeNamedJob(jobs, id, "fresh-model", "fresh-ortho");
    fs.writeFileSync(path.join(dest, "model.glb"), "keep-model");
    fs.writeFileSync(path.join(dest, "orthomosaic.tif"), "keep-ortho");
    await assert.rejects(
      exportJobFiles({ jobsDir: jobs, workspaceRoot: root, jobId: id, destinationDir: dest }),
      (error: unknown) => error instanceof ExportConfirmError,
    );
    assert.equal(fs.readFileSync(path.join(dest, "model.glb")).toString(), "keep-model");
    assert.equal(fs.readFileSync(path.join(dest, "orthomosaic.tif")).toString(), "keep-ortho");
    assert.equal(exportOverwriteConfirmed(EXPORT_OVERWRITE_CANCEL_INDEX), false);
    assert.equal(EXPORT_OVERWRITE_BUTTONS[EXPORT_OVERWRITE_CANCEL_INDEX], "Cancel");
    assert.equal(EXPORT_OVERWRITE_CANCEL_INDEX, 1);

    const replaced = await exportJobFiles({
      jobsDir: jobs,
      workspaceRoot: root,
      jobId: id,
      destinationDir: dest,
      overwrite: true,
    });
    assert.equal(fs.readFileSync(replaced.modelPath).toString(), "fresh-model");
    assert.equal(replaced.orthomosaicPath !== null && fs.readFileSync(replaced.orthomosaicPath).toString(), "fresh-ortho");
    assert.equal(exportOverwriteConfirmed(EXPORT_OVERWRITE_CONFIRM_INDEX), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a destination symlink is replaced and its target is not written", async () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "runtime", "jobs");
    const dest = path.join(root, "exports");
    fs.mkdirSync(dest, { recursive: true });
    writeNamedJob(jobs, id, "fresh-model", "fresh-ortho");
    const modelTarget = path.join(dest, "kept-model.bin");
    const orthoTarget = path.join(dest, "kept-ortho.bin");
    fs.writeFileSync(modelTarget, "do-not-touch-model");
    fs.writeFileSync(orthoTarget, "do-not-touch-ortho");
    fs.symlinkSync(modelTarget, path.join(dest, "model.glb"));
    fs.symlinkSync(orthoTarget, path.join(dest, "orthomosaic.tif"));
    const exported = await exportJobFiles({
      jobsDir: jobs,
      workspaceRoot: root,
      jobId: id,
      destinationDir: dest,
      overwrite: true,
    });
    assert.equal(fs.readFileSync(modelTarget).toString(), "do-not-touch-model");
    assert.equal(fs.readFileSync(orthoTarget).toString(), "do-not-touch-ortho");
    assert.equal(fs.lstatSync(exported.modelPath).isSymbolicLink(), false);
    assert.equal(fs.lstatSync(path.join(dest, "orthomosaic.tif")).isSymbolicLink(), false);
    assert.equal(fs.readFileSync(exported.modelPath).toString(), "fresh-model");
    assert.equal(exported.orthomosaicPath !== null && fs.readFileSync(exported.orthomosaicPath).toString(), "fresh-ortho");
    assert.equal(fs.readdirSync(dest).some((name) => name.endsWith(".partial")), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
