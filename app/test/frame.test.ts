import assert from "node:assert/strict";
import test from "node:test";

import { cameraFit, frameBox, robustExtentFromPositions } from "../shared/frame.ts";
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
