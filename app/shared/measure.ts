export interface LocalPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Measurement {
  readonly distance3d: number;
  readonly horizontal: number;
  readonly elevationDelta: number;
  readonly elevationA: number;
  readonly elevationB: number;
}

/**
 * Undo a vertical-only scale. X and Z stay in true meters.
 * The viewer applies the same correction by converting the hit into the
 * terrain group's local frame, whose scale.y is the exaggeration.
 */
export function undoVerticalScale(point: LocalPoint, exaggeration: number): LocalPoint {
  if (!Number.isFinite(exaggeration) || exaggeration === 0) return point;
  return { x: point.x, y: point.y / exaggeration, z: point.z };
}

/**
 * Distances are in the centered glTF frame: +X east, +Y up, +Z south.
 * Horizontal distance is the XZ length. Absolute elevation adds
 * `origin_offset_xyz[2]`, the elevation of local [0, 0, 0].
 */
export function measurePoints(
  a: LocalPoint,
  b: LocalPoint,
  origin: readonly [number, number, number],
): Measurement {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return {
    distance3d: Math.hypot(dx, dy, dz),
    horizontal: Math.hypot(dx, dz),
    elevationDelta: dy,
    elevationA: origin[2] + a.y,
    elevationB: origin[2] + b.y,
  };
}
