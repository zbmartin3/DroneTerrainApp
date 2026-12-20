import type { BoundsMeters } from "./types.ts";

export interface AxisExtent {
  readonly p1: number;
  readonly p99: number;
}

/** Vertex percentiles. Y from this extent is the only vertical frame (N1). */
export interface RobustExtent {
  readonly count: number;
  readonly x: AxisExtent;
  readonly y: AxisExtent;
  readonly z: AxisExtent;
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
 * p1–p99 of each axis. `blocks` are tightly packed XYZ positions.
 * Sorting happens on copies, so the caller's arrays stay in order.
 */
export function robustExtentFromPositions(blocks: readonly ArrayLike<number>[]): RobustExtent {
  let total = 0;
  for (const block of blocks) total += Math.floor(block.length / 3);
  if (total === 0) {
    const empty = { p1: 0, p99: 0 };
    return { count: 0, x: empty, y: empty, z: empty };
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
  return { count: total, x: axisExtent(xs), y: axisExtent(ys), z: axisExtent(zs) };
}

function finiteSpan(min: number, max: number): boolean {
  return Number.isFinite(min) && Number.isFinite(max) && max > min;
}

/**
 * Horizontal frame from `bounds_meters` when that span is positive.
 * Vertical frame is always the vertex p1–p99. Raw Y extremes are not used (N1).
 */
export function frameBox(bounds: BoundsMeters | null, extent: RobustExtent): FrameBox {
  const useX = bounds !== null && finiteSpan(bounds.min_xyz[0], bounds.max_xyz[0]);
  const useZ = bounds !== null && finiteSpan(bounds.min_xyz[2], bounds.max_xyz[2]);
  const minX = useX && bounds ? bounds.min_xyz[0] : extent.x.p1;
  const maxX = useX && bounds ? bounds.max_xyz[0] : extent.x.p99;
  const minZ = useZ && bounds ? bounds.min_xyz[2] : extent.z.p1;
  const maxZ = useZ && bounds ? bounds.max_xyz[2] : extent.z.p99;
  const minY = extent.count > 0 ? extent.y.p1 : 0;
  const maxY = extent.count > 0 ? extent.y.p99 : 0;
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
  const distance = Math.max(verticalExtent / 2 / (halfTan * fill), horizontalSpan / 2 / (halfTan * aspect * fill), 1);
  const south = distance * Math.sin(tilt);
  const east = Math.max(horizontalSpan * 0.01, 0.05);
  const up = distance * Math.cos(tilt);
  const position: [number, number, number] = [target[0] + east, target[1] + up, target[2] + south];
  return {
    target,
    position,
    near: Math.max(0.05, distance / 200),
    far: Math.max(distance * 14, Math.max(spanX, spanY, spanZ, 1) * 20),
  };
}
