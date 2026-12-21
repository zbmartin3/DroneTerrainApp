import type { BoundsMeters } from "./types.ts";

export interface AxisExtent {
  readonly p1: number;
  readonly p99: number;
}

/**
 * Vertex percentiles plus the vertical frame.
 * Y p1–p99 ignore isolated outliers (N1). `yFrame` then grows through a
 * continuous tail so a real spike stays inside the camera fit.
 */
export interface RobustExtent {
  readonly count: number;
  readonly x: AxisExtent;
  readonly y: AxisExtent;
  readonly z: AxisExtent;
  readonly yFrame: AxisExtent;
}

export interface FrameBox {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface CameraFit {
  readonly target: readonly [number, number, number];
  readonly position: readonly [number, number, number];
  readonly near: number;
  readonly far: number;
}

function percentile(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return 0;
  const rank = (sorted.length - 1) * p;
  const lo = Math.floor(rank);
  const hi = Math.min(sorted.length - 1, Math.ceil(rank));
  const weight = rank - lo;
  return (sorted[lo] ?? 0) * (1 - weight) + (sorted[hi] ?? 0) * weight;
}

function axisExtent(values: Float32Array): AxisExtent {
  values.sort();
  return { p1: percentile(values, 0.01), p99: percentile(values, 0.99) };
}

/**
 * Grow from the robust percentile through neighbouring samples.
 * A jump larger than the terrain's own spacing is an isolated outlier and stops
 * the walk, so raw Y extremes alone never set the frame (N1). A continuous
 * canopy or pole continues to the real tip.
 */
function supportedVertical(sorted: Float32Array, robust: AxisExtent): AxisExtent {
  if (sorted.length === 0) return { p1: 0, p99: 0 };
  const span = Math.max(robust.p99 - robust.p1, 0);
  const jump = Math.max(span * 0.35, 2);
  let lowIndex = 0;
  while (lowIndex < sorted.length && (sorted[lowIndex] ?? 0) < robust.p1) lowIndex += 1;
  let highIndex = sorted.length - 1;
  while (highIndex > 0 && (sorted[highIndex] ?? 0) > robust.p99) highIndex -= 1;

  let min = robust.p1;
  let previous = sorted[lowIndex] ?? robust.p1;
  for (let index = lowIndex; index >= 0; index -= 1) {
    const value = sorted[index] ?? previous;
    if (previous - value > jump) break;
    min = value;
    previous = value;
  }

  let max = robust.p99;
  previous = sorted[highIndex] ?? robust.p99;
  for (let index = highIndex; index < sorted.length; index += 1) {
    const value = sorted[index] ?? previous;
    if (value - previous > jump) break;
    max = value;
    previous = value;
  }
  return { p1: min, p99: max };
}

/**
 * p1–p99 of each axis. `blocks` are tightly packed XYZ positions.
 * Sorting happens on copies, so the caller's arrays stay in order.
 */
export function robustExtentFromPositions(blocks: readonly ArrayLike<number>[]): RobustExtent {
  let total = 0;
  for (const block of blocks) total += Math.floor(block.length / 3);
  if (total === 0) {
    const empty = { p1: 0, p99: 0 };
    return { count: 0, x: empty, y: empty, z: empty, yFrame: empty };
  }
  const xs = new Float32Array(total);
  const ys = new Float32Array(total);
  const zs = new Float32Array(total);
  let cursor = 0;
  for (const block of blocks) {
    const count = Math.floor(block.length / 3);
    for (let index = 0; index < count; index += 1) {
      xs[cursor] = Number(block[index * 3] ?? 0);
      ys[cursor] = Number(block[index * 3 + 1] ?? 0);
      zs[cursor] = Number(block[index * 3 + 2] ?? 0);
      cursor += 1;
    }
  }
  const y = axisExtent(ys);
  return { count: total, x: axisExtent(xs), y, z: axisExtent(zs), yFrame: supportedVertical(ys, y) };
}

function finiteSpan(min: number, max: number): boolean {
  return Number.isFinite(min) && Number.isFinite(max) && max > min;
}

/**
 * Horizontal frame from `bounds_meters` when that span is positive.
 * Vertical frame starts at vertex p1–p99 and includes a continuous spike.
 * Isolated raw Y extremes are not used (N1).
 */
export function frameBox(bounds: BoundsMeters | null, extent: RobustExtent): FrameBox {
  const useX = bounds !== null && finiteSpan(bounds.min_xyz[0], bounds.max_xyz[0]);
  const useZ = bounds !== null && finiteSpan(bounds.min_xyz[2], bounds.max_xyz[2]);
  const minX = useX && bounds ? bounds.min_xyz[0] : extent.x.p1;
  const maxX = useX && bounds ? bounds.max_xyz[0] : extent.x.p99;
  const minZ = useZ && bounds ? bounds.min_xyz[2] : extent.z.p1;
  const maxZ = useZ && bounds ? bounds.max_xyz[2] : extent.z.p99;
  const vertical = extent.yFrame ?? extent.y;
  const minY = extent.count > 0 ? vertical.p1 : 0;
  const maxY = extent.count > 0 ? vertical.p99 : 0;
  return {
    min: [minX, Math.min(minY, maxY), minZ],
    max: [maxX, Math.max(minY, maxY), maxZ],
  };
}

export interface CameraFitOptions {
  readonly fovDeg?: number;
  readonly aspect?: number;
  /** Fraction of the view the limiting ground span should fill. */
  readonly fill?: number;
}

export interface NorthArrow {
  readonly origin: readonly [number, number, number];
  readonly direction: readonly [number, number, number];
  readonly length: number;
}

/** Scale only Y. The mesh origin stays put, so both corners move. */
export function exaggeratedBox(box: FrameBox, exaggeration: number): FrameBox {
  const scale = Math.min(4, Math.max(1, exaggeration));
  return {
    min: [box.min[0], box.min[1] * scale, box.min[2]],
    max: [box.max[0], box.max[1] * scale, box.max[2]],
  };
}

/**
 * Gold north arrow entirely inside the frame. +Z is south, so the tip is the
 * smaller Z and both the tip and the tail stay between min Z and max Z.
 */
export function northArrow(box: FrameBox): NorthArrow {
  const spanX = Math.max(box.max[0] - box.min[0], 0);
  const spanZ = Math.max(box.max[2] - box.min[2], 1);
  const span = Math.max(spanX, spanZ, 1);
  const length = Math.min(Math.max(span * 0.22, 1), spanZ * 0.45);
  const tipZ = box.min[2] + spanZ * 0.12;
  const originZ = Math.min(tipZ + length, box.max[2] - spanZ * 0.08);
  const fitted = Math.max(Math.min(length, originZ - tipZ), Math.min(1, spanZ * 0.2));
  const origin: [number, number, number] = [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    tipZ + fitted,
  ];
  return { origin, direction: [0, 0, -1], length: fitted };
}

/**
 * glTF frame from the pipeline: +X east, +Y up, +Z south.
 * The camera sits mostly above the frame, a little to the south, looking north.
 * Distance comes from the vertical field of view so the ground fills the view.
 * No axis is negated.
 */
export function cameraFit(box: FrameBox, options: CameraFitOptions = {}): CameraFit {
  const fovDeg = options.fovDeg ?? 45;
  const aspect = options.aspect !== undefined && options.aspect > 0 ? options.aspect : 1.5;
  // 0.98 put the near edge on the canvas (W7). 0.84 leaves a margin around the mesh.
  const fill = options.fill !== undefined && options.fill > 0 && options.fill <= 1 ? options.fill : 0.84;
  const target: [number, number, number] = [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  ];
  const spanX = Math.max(box.max[0] - box.min[0], 0);
  const spanY = Math.max(box.max[1] - box.min[1], 0);
  const spanZ = Math.max(box.max[2] - box.min[2], 0);
  const halfTan = Math.tan(((fovDeg * Math.PI) / 180) / 2);
  // 25° off vertical keeps world-up stable for orbit while the view stays top-down.
  const tilt = (25 * Math.PI) / 180;
  const verticalExtent = Math.max(spanZ * Math.cos(tilt) + spanY * Math.sin(tilt), 1);
  const horizontalSpan = Math.max(spanX, 1);
  let distance = Math.max(verticalExtent / 2 / (halfTan * fill), horizontalSpan / 2 / (halfTan * aspect * fill), 1);
  const east = Math.max(horizontalSpan * 0.01, 0.05);
  const corners: Array<readonly [number, number, number]> = [];
  for (const x of [box.min[0], box.max[0]]) {
    for (const y of [box.min[1], box.max[1]]) {
      for (const z of [box.min[2], box.max[2]]) corners.push([x, y, z]);
    }
  }
  // The ground-span estimate can leave a tall exaggerated corner near the edge.
  // The default fit pulls back until every corner sits inside 0.96 of the view.
  // An explicit fill keeps the older distance so the W7 comparison still holds.
  if (options.fill === undefined) {
    for (let step = 0; step < 8; step += 1) {
      const south = distance * Math.sin(tilt);
      const up = distance * Math.cos(tilt);
      const position: [number, number, number] = [target[0] + east, target[1] + up, target[2] + south];
      const worst = worstCornerNdc(corners, position, target, fovDeg, aspect);
      if (worst <= 0.96) break;
      distance *= worst / 0.96;
    }
  }
  const south = distance * Math.sin(tilt);
  const up = distance * Math.cos(tilt);
  const position: [number, number, number] = [target[0] + east, target[1] + up, target[2] + south];
  return {
    target,
    position,
    near: Math.max(0.05, distance / 200),
    far: Math.max(distance * 14, Math.max(spanX, spanY, spanZ, 1) * 20),
  };
}

function worstCornerNdc(
  corners: ReadonlyArray<readonly [number, number, number]>,
  position: readonly [number, number, number],
  target: readonly [number, number, number],
  fovDeg: number,
  aspect: number,
): number {
  const forward = normalize3([target[0] - position[0], target[1] - position[1], target[2] - position[2]]);
  const right = normalize3(cross3(forward, [0, 1, 0]));
  const up = cross3(right, forward);
  const halfTan = Math.tan(((fovDeg * Math.PI) / 180) / 2);
  let worst = 0;
  for (const corner of corners) {
    const relative: [number, number, number] = [corner[0] - position[0], corner[1] - position[1], corner[2] - position[2]];
    const depth = dot3(relative, forward);
    if (!(depth > 0)) return Number.POSITIVE_INFINITY;
    const ndcX = Math.abs(dot3(relative, right) / (depth * halfTan * aspect));
    const ndcY = Math.abs(dot3(relative, up) / (depth * halfTan));
    worst = Math.max(worst, ndcX, ndcY);
  }
  return worst;
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize3(v: readonly [number, number, number]): [number, number, number] {
  const length = Math.hypot(v[0], v[1], v[2]);
  if (!(length > 0)) return [0, 0, 1];
  return [v[0] / length, v[1] / length, v[2] / length];
}
