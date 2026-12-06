import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as THREE from "three";

import { validateJobMetadata } from "../../pipeline/src/metadata.ts";
import { workspaceRoot } from "../electron/workspace.ts";
import { measurePoints, undoVerticalScale } from "../shared/measure.ts";

const origin = [666950.786228, 3791642.5333405, 214.0693895] as const;

test("a scaled terrain group returns true local meters", () => {
  const group = new THREE.Group();
  group.scale.set(1, 3.5, 1);
  group.updateMatrixWorld(true);
  const local = group.worldToLocal(new THREE.Vector3(4, 35, -2));
  assert.ok(Math.abs(local.x - 4) < 1e-6);
  assert.ok(Math.abs(local.y - 10) < 1e-6);
  assert.ok(Math.abs(local.z - -2) < 1e-6);
  const measured = measurePoints({ x: 0, y: 0, z: 0 }, { x: local.x, y: local.y, z: local.z }, origin);
  assert.equal(measured.elevationDelta, local.y);
  assert.notEqual(measured.elevationDelta, 35);
});

test("exaggeration changes the drawn height and not the measurement", () => {
  const a = { x: 0, y: 10, z: 0 };
  const b = { x: 30, y: 16, z: 40 };
  const plain = measurePoints(a, b, origin);
  const exaggerated = measurePoints(
    undoVerticalScale({ x: a.x, y: a.y * 3.5, z: a.z }, 3.5),
    undoVerticalScale({ x: b.x, y: b.y * 3.5, z: b.z }, 3.5),
    origin,
  );
  assert.equal(exaggerated.distance3d, plain.distance3d);
  assert.equal(exaggerated.horizontal, plain.horizontal);
  assert.equal(exaggerated.elevationDelta, plain.elevationDelta);
  assert.equal(exaggerated.elevationA, plain.elevationA);
  assert.equal(plain.horizontal, 50);
  assert.equal(plain.elevationDelta, 6);
  assert.ok(Math.abs(plain.elevationA - (origin[2] + 10)) < 1e-9);
  assert.ok(plain.distance3d > plain.horizontal);
});

/**
 * Ground truth is the X edge of bounds_meters for fast_preview job
 * 161249e0 (dev_sample). The glTF POSITION accessor min/max is the file's
 * own extent. The measurement of those two X extremes must match the
 * metadata edge within 2%.
 */
test("a known bounds edge matches the glb and the measurement", () => {
  const jobDir = path.join(workspaceRoot(), "runtime", "jobs", "161249e0-cc11-40b9-9541-13a1976becec");
  const metadataPath = path.join(jobDir, "metadata.json");
  const glbPath = path.join(jobDir, "model.glb");
  if (!fs.existsSync(metadataPath) || !fs.existsSync(glbPath)) {
    return;
  }
  const validated = validateJobMetadata(JSON.parse(fs.readFileSync(metadataPath, "utf8")));
  assert.equal(validated.ok, true);
  if (!validated.ok) return;
  const bounds = validated.value.bounds_meters;
  const truth = bounds.max_xyz[0] - bounds.min_xyz[0];
  const handle = fs.openSync(glbPath, "r");
  const header = Buffer.alloc(20);
  fs.readSync(handle, header, 0, 20, 0);
  const jsonLength = header.readUInt32LE(12);
  const json = Buffer.alloc(jsonLength);
  fs.readSync(handle, json, 0, jsonLength, 20);
  fs.closeSync(handle);
  const document = JSON.parse(json.toString("utf8")) as {
    accessors?: Array<{ min?: number[]; max?: number[] }>;
  };
  const accessor = document.accessors?.find((item) => item.min?.length === 3 && item.max?.length === 3);
  assert.ok(accessor?.min && accessor.max);
  const fileSpan = (accessor?.max?.[0] ?? 0) - (accessor?.min?.[0] ?? 0);
  const fileError = Math.abs(fileSpan - truth) / truth;
  assert.ok(fileError < 0.02, `glb X span error ${(fileError * 100).toFixed(3)}%`);
  const measured = measurePoints(
    { x: accessor?.min?.[0] ?? 0, y: 0, z: 0 },
    { x: accessor?.max?.[0] ?? 0, y: 0, z: 0 },
    validated.value.origin_offset_xyz,
  );
  const toolError = Math.abs(measured.horizontal - truth) / truth;
  assert.equal(measured.elevationDelta, 0);
  assert.ok(toolError < 0.02, `measurement error ${(toolError * 100).toFixed(3)}%`);
  fs.mkdirSync(path.join(workspaceRoot(), "logs", "m3"), { recursive: true });
  fs.writeFileSync(
    path.join(workspaceRoot(), "logs", "m3", "distance.json"),
    JSON.stringify(
      {
        method: "bounds_meters X edge versus POSITION accessor min/max X, job 161249e0 fast_preview",
        truth_m: truth,
        accessor_span_m: fileSpan,
        measured_horizontal_m: measured.horizontal,
        error_ratio: toolError,
      },
      null,
      2,
    ),
  );
});
