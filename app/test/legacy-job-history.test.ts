import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { loadDesignOverlay } from "../electron/design-overlay-io.ts";
import { listSavedJobs, readSavedJob } from "../electron/job-library.ts";
import { jobsDir, resolveWorkspaceRoot, workspaceRoot } from "../electron/workspace.ts";
import {
  defaultWorkspaceRoot,
  legacyWorkspaceRoot,
  remapJobMetadataPaths,
  remapLegacyWorkspacePath,
} from "../../pipeline/src/legacy-paths.ts";
import { validateJobMetadata } from "../../pipeline/src/metadata.ts";
import { resolveTerrainModel } from "../electron/terrain-files.ts";

const LEGACY_JOB = "bea5773e-c945-48b2-bed7-3ac20c7088e2";
const CANCELED_JOB = "3652b8ac-c2af-43ba-a6bb-dade08b11078";
const FIXTURE_JOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function sha256(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "m4", "legacy-history");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "jobs-"));
}

test("default workspace root is the moved Documents/AI Projects folder", () => {
  const home = path.join("/home", "pilot");
  assert.equal(resolveWorkspaceRoot(undefined, home), defaultWorkspaceRoot(home));
  assert.equal(
    resolveWorkspaceRoot(undefined, home),
    path.join(home, "Documents", "AI Projects", "DroneTerrainApp"),
  );
  assert.notEqual(resolveWorkspaceRoot(undefined, home), legacyWorkspaceRoot(home));
  assert.equal(workspaceRoot(), resolveWorkspaceRoot(process.env.DRONE_TERRAIN_WORKSPACE_ROOT, os.homedir()));
});

test("legacy path remap is boundary-aware and leaves external folders unchanged", () => {
  const home = os.homedir();
  const current = defaultWorkspaceRoot(home);
  const legacy = legacyWorkspaceRoot(home);
  assert.equal(remapLegacyWorkspacePath(legacy, current, home), current);
  assert.equal(
    remapLegacyWorkspacePath(path.join(legacy, "runtime", "jobs", LEGACY_JOB, "model.glb"), current, home),
    path.join(current, "runtime", "jobs", LEGACY_JOB, "model.glb"),
  );
  assert.equal(
    remapLegacyWorkspacePath(`${legacy}Backup/photos`, current, home),
    `${legacy}Backup/photos`,
  );
  const external = path.join(home, "Desktop", "Swann Rdg Map");
  assert.equal(remapLegacyWorkspacePath(external, current, home), external);
});

test("legacy metadata paths remap in memory and do not rewrite a fixture metadata file", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    const dir = path.join(jobs, FIXTURE_JOB);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "model.glb"), "glb-bytes");
    fs.writeFileSync(path.join(dir, "orthomosaic.tif"), "tif");
    const home = os.homedir();
    const legacy = legacyWorkspaceRoot(home);
    const metadata = {
      job_id: FIXTURE_JOB,
      source_dir: path.join(legacy, "fixtures", "scale_flight"),
      preset: "high_detail",
      crs: "EPSG:32616",
      origin_offset_xyz: [1, 2, 3],
      bounds_meters: { min_xyz: [-1, -1, -1], max_xyz: [1, 1, 1] },
      gsd_cm: 2,
      processing_seconds: 10,
      model_path: path.join(legacy, "runtime", "jobs", FIXTURE_JOB, "model.glb"),
      orthomosaic_path: path.join(legacy, "runtime", "jobs", FIXTURE_JOB, "orthomosaic.tif"),
    };
    const metadataPath = path.join(dir, "metadata.json");
    fs.writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);
    const before = sha256(metadataPath);
    const listed = listSavedJobs(jobs);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.job_id, FIXTURE_JOB);
    assert.equal(listed[0]?.has_orthomosaic, true);
    const opened = readSavedJob(jobs, FIXTURE_JOB);
    assert.equal(opened.job_id, FIXTURE_JOB);
    assert.equal(opened.has_orthomosaic, true);
    const validated = validateJobMetadata(metadata);
    assert.equal(validated.ok, true);
    if (validated.ok) {
      const remapped = remapJobMetadataPaths(validated.value, workspaceRoot(), home);
      assert.equal(remapped.model_path, path.join(workspaceRoot(), "runtime", "jobs", FIXTURE_JOB, "model.glb"));
      assert.equal(remapped.source_dir, path.join(workspaceRoot(), "fixtures", "scale_flight"));
    }
    assert.equal(sha256(metadataPath), before);
    assert.equal(JSON.parse(fs.readFileSync(metadataPath, "utf8")).model_path, metadata.model_path);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("overlay loading works from a fixture when needed", () => {
  const root = tempRoot();
  try {
    const jobs = path.join(root, "jobs");
    const dir = path.join(jobs, FIXTURE_JOB);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "model.glb"), "glb-bytes");
    fs.writeFileSync(
      path.join(dir, "metadata.json"),
      JSON.stringify({
        job_id: FIXTURE_JOB,
        source_dir: path.join(root, "photos"),
        preset: "fast_preview",
        crs: "EPSG:32616",
        origin_offset_xyz: [1, 2, 3],
        bounds_meters: { min_xyz: [-1, -1, -1], max_xyz: [1, 1, 1] },
        gsd_cm: 5,
        processing_seconds: 12,
        model_path: path.join(dir, "model.glb"),
        orthomosaic_path: null,
      }),
    );
    fs.writeFileSync(
      path.join(dir, "design-overlay.json"),
      JSON.stringify({
        version: 1,
        job_id: FIXTURE_JOB,
        objects: [
          {
            id: "d2d9d757-f351-47a7-b783-3f5385e59095",
            kind: "firepit",
            x: 1,
            y: 2,
            z: 3,
            rotation_y: 0,
            scale: 1,
          },
        ],
      }),
    );
    const loaded = loadDesignOverlay(jobs, FIXTURE_JOB);
    assert.equal(loaded.warning, null);
    assert.equal(loaded.overlay.objects.length, 1);
    assert.equal(loaded.overlay.objects[0]?.kind, "firepit");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the saved Dec 20 job lists and opens from the moved root without rewriting files", () => {
  const jobs = jobsDir(defaultWorkspaceRoot(os.homedir()));
  const jobDir = path.join(jobs, LEGACY_JOB);
  if (!fs.existsSync(jobDir)) {
    assert.fail(`expected saved job at ${jobDir}`);
  }
  const modelPath = path.join(jobDir, "model.glb");
  const metadataPath = path.join(jobDir, "metadata.json");
  const overlayPath = path.join(jobDir, "design-overlay.json");
  const orthoPath = path.join(jobDir, "orthomosaic.tif");
  const before = {
    model: sha256(modelPath),
    metadata: sha256(metadataPath),
    overlay: fs.existsSync(overlayPath) ? sha256(overlayPath) : null,
    ortho: sha256(orthoPath),
  };
  assert.equal(before.model, "a9b4fff8d47c074acf0d011ba45b25a6da1e85f13a2917dd9738e1b072bae6c6");
  assert.equal(before.metadata, "05c1f68a57c24a67f566a2f1cae0dab437fd37235fff9ad58de390e7e345d007");

  const listed = listSavedJobs(jobs);
  assert.ok(listed.some((job) => job.job_id === LEGACY_JOB), "legacy job must appear in history");
  const opened = readSavedJob(jobs, LEGACY_JOB);
  assert.equal(opened.job_id, LEGACY_JOB);
  assert.equal(opened.has_orthomosaic, true);
  assert.ok(opened.byte_size > 0);
  const terrain = resolveTerrainModel(jobs, `terrain://jobs/${LEGACY_JOB}/model.glb`);
  assert.equal(terrain.ok, true);
  if (terrain.ok) assert.equal(terrain.file, fs.realpathSync.native(modelPath));

  if (fs.existsSync(overlayPath)) {
    const loaded = loadDesignOverlay(jobs, LEGACY_JOB);
    assert.equal(loaded.warning, null);
    assert.ok(loaded.overlay.objects.length >= 1);
  } else {
    const loaded = loadDesignOverlay(jobs, LEGACY_JOB);
    assert.equal(loaded.overlay.objects.length, 0);
  }

  const stored = JSON.parse(fs.readFileSync(metadataPath, "utf8")) as {
    model_path: string;
    orthomosaic_path: string;
    source_dir: string;
  };
  assert.equal(stored.model_path.startsWith(`${legacyWorkspaceRoot(os.homedir())}${path.sep}`), true);
  assert.equal(sha256(modelPath), before.model);
  assert.equal(sha256(metadataPath), before.metadata);
  assert.equal(sha256(orthoPath), before.ortho);
  if (before.overlay !== null) assert.equal(sha256(overlayPath), before.overlay);
});

test("today's canceled job files stay in place and are not restored from Trash", () => {
  const canceledDir = path.join(legacyWorkspaceRoot(os.homedir()), "runtime", "jobs", CANCELED_JOB);
  if (!fs.existsSync(canceledDir)) {
    assert.fail(`expected canceled job at ${canceledDir}`);
  }
  const statusPath = path.join(canceledDir, "job-status.json");
  const preflightPath = path.join(canceledDir, "preflight.json");
  const beforeStatus = sha256(statusPath);
  const beforePreflight = sha256(preflightPath);
  const status = JSON.parse(fs.readFileSync(statusPath, "utf8")) as { status: string; job_id: string };
  assert.equal(status.job_id, CANCELED_JOB);
  assert.equal(status.status, "canceled");
  const listed = listSavedJobs(jobsDir(defaultWorkspaceRoot(os.homedir())));
  assert.equal(listed.some((job) => job.job_id === CANCELED_JOB), false);
  assert.equal(sha256(statusPath), beforeStatus);
  assert.equal(sha256(preflightPath), beforePreflight);
  assert.equal(fs.existsSync(path.join(canceledDir, "model.glb")), false);
});
