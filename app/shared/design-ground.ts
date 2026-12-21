/**
 * Ground placement for design objects. Coordinates are the unexaggerated
 * local terrain frame. A downward sample uses the highest surface at (x, z).
 */

export interface GroundTriangle {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
}

export interface GroundPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const EPS = 1e-8;

function heightOnTriangle(triangle: GroundTriangle, x: number, z: number): number | null {
  const v0x = triangle.bx - triangle.ax;
  const v0z = triangle.bz - triangle.az;
  const v1x = triangle.cx - triangle.ax;
  const v1z = triangle.cz - triangle.az;
  const v2x = x - triangle.ax;
  const v2z = z - triangle.az;
  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;
  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < EPS) return null;
  const u = (dot11 * dot02 - dot01 * dot12) / denom;
  const v = (dot00 * dot12 - dot01 * dot02) / denom;
  if (u < -EPS || v < -EPS || u + v > 1 + EPS) return null;
  return triangle.ay + u * (triangle.by - triangle.ay) + v * (triangle.cy - triangle.ay);
}

/** Highest terrain height at (x, z), or null when the sample misses the mesh. */
export function heightOnGround(x: number, z: number, triangles: readonly GroundTriangle[]): number | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  let best: number | null = null;
  for (const triangle of triangles) {
    const y = heightOnTriangle(triangle, x, z);
    if (y === null || !Number.isFinite(y)) continue;
    if (best === null || y > best) best = y;
  }
  return best;
}

/** Keep x and z, replace y with the terrain surface. */
export function snapToGround(x: number, z: number, triangles: readonly GroundTriangle[]): GroundPoint | null {
  const y = heightOnGround(x, z, triangles);
  if (y === null) return null;
  return { x, y, z };
}

/**
 * Follow the surface while dragging. If the new (x, z) misses the mesh, keep
 * the previous grounded point so the object does not fall through a hole.
 */
export function followGround(
  nextX: number,
  nextZ: number,
  previous: GroundPoint,
  triangles: readonly GroundTriangle[],
): GroundPoint {
  const snapped = snapToGround(nextX, nextZ, triangles);
  return snapped ?? previous;
}
