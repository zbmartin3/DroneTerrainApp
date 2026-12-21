import assert from "node:assert/strict";
import test from "node:test";

import { followGround, heightOnGround, snapToGround, type GroundTriangle } from "../shared/design-ground.ts";
import {
  emptyDesignOverlay,
  serializeDesignOverlay,
  validateDesignOverlay,
  type DesignOverlay,
} from "../shared/design-overlay.ts";

const jobId = "bea5773e-c945-48b2-bed7-3ac20c7088e2";

const flat: GroundTriangle = {
  ax: -2,
  ay: 1,
  az: -2,
  bx: 2,
  by: 1,
  bz: -2,
  cx: 0,
  cy: 3,
  cz: 2,
};

test("overlay schema accepts a firepit, plant, and roof and rejects a bad kind", () => {
  const overlay: DesignOverlay = {
    version: 1,
    job_id: jobId,
    objects: [
      { id: "11111111-1111-4111-8111-111111111111", kind: "firepit", x: 1, y: 2, z: 3, rotation_y: 0.2, scale: 1 },
      { id: "22222222-2222-4222-8222-222222222222", kind: "plant", x: 0, y: 1, z: 0, rotation_y: 0, scale: 1.5 },
      { id: "33333333-3333-4333-8333-333333333333", kind: "roof", x: -1, y: 0.5, z: 4, rotation_y: 1, scale: 0.8 },
    ],
  };
  const ok = validateDesignOverlay(overlay, jobId);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.objects.length, 3);
  const bad = validateDesignOverlay(
    { ...overlay, objects: [{ ...overlay.objects[0], kind: "tree" }] },
    jobId,
  );
  assert.equal(bad.ok, false);
  const mismatch = validateDesignOverlay(overlay, "161249e0-cc11-40b9-9541-13a1976becec");
  assert.equal(mismatch.ok, false);
  const roundTrip = validateDesignOverlay(JSON.parse(serializeDesignOverlay(overlay)), jobId);
  assert.equal(roundTrip.ok, true);
  if (roundTrip.ok) assert.deepEqual(roundTrip.value, overlay);
  assert.deepEqual(emptyDesignOverlay(jobId).objects, []);
});

test("ground placement interpolates the surface and stays put when a drag misses", () => {
  const mid = snapToGround(0, -2, [flat]);
  assert.ok(mid);
  assert.equal(mid?.y, 1);
  const peak = heightOnGround(0, 2, [flat]);
  assert.equal(peak, 3);
  const slope = snapToGround(0, 0, [flat]);
  assert.ok(slope);
  assert.ok(Math.abs((slope?.y ?? 0) - 2) < 1e-9);
  assert.equal(snapToGround(9, 9, [flat]), null);
  const previous = { x: 0, y: 2, z: 0 };
  const stayed = followGround(9, 9, previous, [flat]);
  assert.deepEqual(stayed, previous);
  const moved = followGround(0, -2, previous, [flat]);
  assert.equal(moved.x, 0);
  assert.equal(moved.z, -2);
  assert.equal(moved.y, 1);
});
