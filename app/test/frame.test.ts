import assert from "node:assert/strict";
import test from "node:test";

import { cameraFit, exaggeratedBox, frameBox, northArrow, robustExtentFromPositions } from "../shared/frame.ts";
import type { BoundsMeters } from "../shared/types.ts";

function dot(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v: readonly [number, number, number]): [number, number, number] {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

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

test("a continuous tall spike stays in the vertical frame", () => {
  const positions: number[] = [];
  for (let index = 0; index < 196; index += 1) positions.push(0, 1, 0);
  for (let step = 0; step <= 20; step += 1) positions.push(-6, 1 + step * 0.6, -24);
  positions.push(0, 80, 0, 0, -50, 0);
  const box = frameBox({ min_xyz: [-20, -50, -30], max_xyz: [20, 80, 12] }, robustExtentFromPositions([positions]));
  assert.ok(box.max[1] >= 12.9, `spike tip ${box.max[1]} was left out of the frame`);
  assert.ok(box.max[1] < 20, `y max ${box.max[1]} used the isolated outlier`);
  assert.ok(box.min[1] > -10, `y min ${box.min[1]} used the isolated outlier`);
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

function projectNdc(
  fit: ReturnType<typeof cameraFit>,
  point: readonly [number, number, number],
  aspect: number,
): { ndcX: number; ndcY: number } {
  const forward = normalize([
    fit.target[0] - fit.position[0],
    fit.target[1] - fit.position[1],
    fit.target[2] - fit.position[2],
  ]);
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const relative: [number, number, number] = [
    point[0] - fit.position[0],
    point[1] - fit.position[1],
    point[2] - fit.position[2],
  ];
  const depth = dot(relative, forward);
  const halfTan = Math.tan(((45 * Math.PI) / 180) / 2);
  return {
    ndcX: dot(relative, right) / (depth * halfTan * aspect),
    ndcY: dot(relative, up) / (depth * halfTan),
  };
}

test("4x exaggeration keeps a tall spike inside the canvas", () => {
  const positions: number[] = [];
  for (let index = 0; index < 400; index += 1) {
    const y = -11.5 + (index % 40) * 0.41;
    positions.push((index % 20) - 10, y, (index % 17) - 8);
  }
  for (let step = 0; step <= 30; step += 1) positions.push(-6.4, 4.9 + step * 0.295, -24.3);
  const bounds: BoundsMeters = {
    min_xyz: [-49.62, -13.75, -51.0],
    max_xyz: [49.62, 13.75, 51.0],
  };
  const box = frameBox(bounds, robustExtentFromPositions([positions]));
  assert.ok(box.max[1] > 13, `frame top ${box.max[1]} missed the spike`);
  const scaled = exaggeratedBox(box, 4);
  const aspect = 1.5;
  const fit = cameraFit(scaled, { fovDeg: 45, aspect });
  const tip: [number, number, number] = [-6.4, box.max[1] * 4, -24.3];
  const projected = projectNdc(fit, tip, aspect);
  assert.ok(Math.abs(projected.ndcX) < 0.96, `4x spike x ${projected.ndcX} clips the view`);
  assert.ok(Math.abs(projected.ndcY) < 0.96, `4x spike y ${projected.ndcY} clips the view`);
  for (const x of [scaled.min[0], scaled.max[0]]) {
    for (const y of [scaled.min[1], scaled.max[1]]) {
      for (const z of [scaled.min[2], scaled.max[2]]) {
        const corner = projectNdc(fit, [x, y, z], aspect);
        assert.ok(Math.abs(corner.ndcX) < 1, `4x corner x ${corner.ndcX} clips the view`);
        assert.ok(Math.abs(corner.ndcY) < 1, `4x corner y ${corner.ndcY} clips the view`);
      }
    }
  }
});

test("auto-frame keeps the near edge of the mesh inside the view", () => {
  const box = { min: [-40, -5, -30] as const, max: [40, 5, 30] as const };
  const fit = cameraFit(box, { fovDeg: 45, aspect: 1.5 });
  const tight = cameraFit(box, { fovDeg: 45, aspect: 1.5, fill: 0.98 });
  const distance = (camera: typeof fit): number =>
    Math.hypot(camera.position[0] - camera.target[0], camera.position[1] - camera.target[1], camera.position[2] - camera.target[2]);
  assert.ok(distance(fit) > distance(tight), "the default fit sits farther back than fill 0.98");

  const forward = normalize([
    fit.target[0] - fit.position[0],
    fit.target[1] - fit.position[1],
    fit.target[2] - fit.position[2],
  ]);
  const worldUp: [number, number, number] = [0, 1, 0];
  const right = normalize(cross(forward, worldUp));
  const up = cross(right, forward);
  const halfTan = Math.tan(((45 * Math.PI) / 180) / 2);
  const corners: Array<readonly [number, number, number]> = [];
  for (const x of [box.min[0], box.max[0]]) {
    for (const y of [box.min[1], box.max[1]]) {
      for (const z of [box.min[2], box.max[2]]) corners.push([x, y, z]);
    }
  }
  for (const corner of corners) {
    const relative: [number, number, number] = [
      corner[0] - fit.position[0],
      corner[1] - fit.position[1],
      corner[2] - fit.position[2],
    ];
    const depth = dot(relative, forward);
    assert.ok(depth > fit.near && depth < fit.far, `corner depth ${depth}`);
    const ndcX = dot(relative, right) / (depth * halfTan * 1.5);
    const ndcY = dot(relative, up) / (depth * halfTan);
    assert.ok(Math.abs(ndcX) < 1, `corner x ${ndcX} clips the view`);
    assert.ok(Math.abs(ndcY) < 1, `corner y ${ndcY} clips the view`);
  }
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
