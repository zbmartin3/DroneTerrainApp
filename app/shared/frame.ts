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

/**
 * glTF frame from the pipeline: +X east, +Y up, +Z south.
 * The camera sits south of the frame and above it, looking north.
 * No axis is negated.
 */
export function cameraFit(box: FrameBox): CameraFit {
  const target: [number, number, number] = [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  ];
  const spanX = Math.max(box.max[0] - box.min[0], 0);
  const spanY = Math.max(box.max[1] - box.min[1], 0);
  const spanZ = Math.max(box.max[2] - box.min[2], 0);
  const radius = Math.max(spanX, spanY, spanZ, 1) / 2;
  const distance = radius * 3.15;
  const position: [number, number, number] = [
    target[0] + radius * 0.15,
    target[1] + distance * 0.58,
    target[2] + distance,
  ];
  return {
    target,
    position,
    near: Math.max(0.05, radius / 200),
    far: Math.max(distance * 14, radius * 40),
  };
}
