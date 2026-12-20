import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { validateJobMetadata } from "../pipeline/src/metadata.ts";
import { WORKSPACE_ROOT } from "./harness/workspace.mts";

/**
 * Contract checks for pipeline/src/metadata.ts `validateJobMetadata`.
 * Imported from tests/ only. If a case fails, the implementation disagrees
 * with the M0 lock: do not patch pipeline/src and do not weaken these tests.
 * Coordinator lock: orthomosaic_path is JSON null when no orthomosaic was
 * produced, not an empty string.
 */

function validDocument(): Record<string, unknown> {
  return {
    job_id: "m0-shape",
    source_dir: path.join(WORKSPACE_ROOT, "fixtures", "dev_sample"),
    preset: "fast_preview",
    crs: "EPSG:32616",
    origin_offset_xyz: [100, 200.5, 10],
    bounds_meters: {
      min_xyz: [-5, -4, -0.5],
      max_xyz: [5, 4, 1.5],
    },
    gsd_cm: 3.2,
    processing_seconds: 12.5,
    model_path: path.join(WORKSPACE_ROOT, "runtime", "jobs", "m0-shape", "model.glb"),
    orthomosaic_path: path.join(WORKSPACE_ROOT, "runtime", "jobs", "m0-shape", "orthomosaic.tif"),
  };
}

test("valid metadata document is accepted", () => {
  const result = validateJobMetadata(validDocument());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.job_id, "m0-shape");
  assert.equal(result.value.preset, "fast_preview");
  assert.deepEqual(result.value.bounds_meters.min_xyz, [-5, -4, -0.5]);
  assert.deepEqual(result.value.bounds_meters.max_xyz, [5, 4, 1.5]);
  assert.equal(
    result.value.orthomosaic_path,
    path.join(WORKSPACE_ROOT, "runtime", "jobs", "m0-shape", "orthomosaic.tif"),
  );
});

test("orthomosaic_path JSON null is accepted", () => {
  const result = validateJobMetadata({ ...validDocument(), orthomosaic_path: null });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.orthomosaic_path, null);
});

test("orthomosaic_path empty string is rejected", () => {
  const result = validateJobMetadata({ ...validDocument(), orthomosaic_path: "" });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.some((error) => error.field === "orthomosaic_path"));
});

test("unknown keys are rejected", () => {
  const result = validateJobMetadata({ ...validDocument(), not_in_contract: true });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.some((error) => error.field === "not_in_contract"));
});

test("bounds_meters must be an object with min_xyz and max_xyz", () => {
  const arrayBounds = validateJobMetadata({
    ...validDocument(),
    bounds_meters: [-1, -1, -1, 1, 1, 1],
  });
  assert.equal(arrayBounds.ok, false);
  if (!arrayBounds.ok) {
    assert.ok(arrayBounds.errors.some((error) => error.field === "bounds_meters"));
  }

  const wrongKeys = validateJobMetadata({
    ...validDocument(),
    bounds_meters: { min: [0, 0, 0], max: [1, 1, 1] },
  });
  assert.equal(wrongKeys.ok, false);
  if (!wrongKeys.ok) {
    assert.ok(wrongKeys.errors.some((error) => error.field.startsWith("bounds_meters")));
  }

  const missingMax = validateJobMetadata({
    ...validDocument(),
    bounds_meters: { min_xyz: [0, 0, 0] },
  });
  assert.equal(missingMax.ok, false);
  if (!missingMax.ok) {
    assert.ok(missingMax.errors.some((error) => error.field.startsWith("bounds_meters")));
  }
});
