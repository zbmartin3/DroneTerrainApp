import assert from "node:assert/strict";
import test from "node:test";

import { cameraFit, exaggeratedBox, frameBox, northArrow, robustExtentFromPositions } from "../shared/frame.ts";
import type { BoundsMeters } from "../shared/types.ts";

test("percentiles use the 1st and 99th ranks", () => {
  const positions: number[] = [];
  for (let value = 0; value < 100; value += 1) positions.push(value, 0, 0);
  const extent = robustExtentFromPositions([positions]);
  assert.equal(extent.count, 100);
  assert.ok(Math.abs(extent.x.p1 - 0.99) < 1e-4);
  assert.ok(Math.abs(extent.x.p99 - 98.01) < 1e-4);
});

test("the frame never uses raw Y extremes", () => {
  const positions: number[] = [];
  positions.push(0, -50, 0, 0, -50, 0, 0, 80, 0, 0, 80, 0);
  for (let index = 0; index < 196; index += 1) positions.push(0, 1, 0);
  const bounds: BoundsMeters = { min_xyz: [-20, -50, -8], max_xyz: [20, 80, 12] };
  const box = frameBox(bounds, robustExtentFromPositions([positions]));
  assert.equal(box.min[0], -20);
  assert.equal(box.max[0], 20);
  assert.equal(box.min[2], -8);
  assert.equal(box.max[2], 12);
  assert.ok(box.min[1] > -10, `y min ${box.min[1]} used a raw extreme`);
  assert.ok(box.max[1] < 20, `y max ${box.max[1]} used a raw extreme`);
});

test("a missing horizontal bound falls back to p1-p99", () => {
  const positions: number[] = [];
  for (let index = 0; index < 50; index += 1) positions.push(0, 1, 2);
  for (let index = 0; index < 50; index += 1) positions.push(20, 1, 6);
  const box = frameBox(null, robustExtentFromPositions([positions]));
  assert.equal(box.min[0], 0);
  assert.equal(box.max[0], 20);
  assert.equal(box.min[2], 2);
  assert.equal(box.max[2], 6);
});

test("the camera sits south and above the frame, looking north", () => {
  const box = frameBox(
    { min_xyz: [-40, -5, -30], max_xyz: [40, 5, 30] },
    robustExtentFromPositions([[0, 0, 0, 1, 2, 1]]),
  );
  const fit = cameraFit(box);
  assert.ok(fit.position[1] > fit.target[1], "camera is above the target");
  assert.ok(fit.position[2] > fit.target[2], "camera is south of the target (+Z)");
  assert.ok(fit.far > fit.near);
  assert.ok(fit.position[0] > fit.target[0]);
});

test("top-down framing fills more of the view than a far oblique camera", () => {
  const box = { min: [-40, -1, -30] as const, max: [40, 1, 30] as const };
  const fit = cameraFit(box, { fovDeg: 45, aspect: 1.5, fill: 0.88 });
  const span = Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2]);
  const oldDistance = (span / 2) * 3.15;
  const dx = fit.position[0] - fit.target[0];
  const dy = fit.position[1] - fit.target[1];
  const dz = fit.position[2] - fit.target[2];
  const distance = Math.hypot(dx, dy, dz);
  assert.ok(distance < oldDistance, `distance ${distance} is not closer than ${oldDistance}`);
  assert.ok(dy > dz, "camera is mostly above the ground");
  assert.ok(dz > 0, "camera stays south of the target");
});

test("exaggeration refits a taller frame from farther above", () => {
  const box = { min: [-8, -6, -8] as const, max: [8, 6, 8] as const };
  const low = cameraFit(exaggeratedBox(box, 1), { fovDeg: 45, aspect: 1, fill: 0.88 });
  const high = cameraFit(exaggeratedBox(box, 4), { fovDeg: 45, aspect: 1, fill: 0.88 });
  assert.ok(high.position[1] > low.position[1], "4× exaggeration moves the camera up");
  assert.equal(exaggeratedBox(box, 4).max[1], 24);
  assert.equal(exaggeratedBox(box, 4).min[0], box.min[0]);
});

test("the north arrow tip and tail stay inside the frame", () => {
  const box = { min: [-40, 0, -30] as const, max: [40, 4, 30] as const };
  const arrow = northArrow(box);
  const tipZ = arrow.origin[2] + arrow.direction[2] * arrow.length;
  assert.equal(arrow.direction[2], -1);
  assert.ok(arrow.length > 0);
  assert.ok(arrow.origin[0] >= box.min[0] && arrow.origin[0] <= box.max[0]);
  assert.ok(arrow.origin[1] >= box.min[1] && arrow.origin[1] <= box.max[1]);
  assert.ok(arrow.origin[2] >= box.min[2] && arrow.origin[2] <= box.max[2], `tail ${arrow.origin[2]}`);
  assert.ok(tipZ >= box.min[2] && tipZ <= box.max[2], `tip ${tipZ}`);
  assert.ok(tipZ < arrow.origin[2], "the arrow points north");
});
