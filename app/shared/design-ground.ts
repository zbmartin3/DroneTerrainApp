import {
  FIREPIT_RADIUS_M,
  PLANT_FOOTPRINT_RADIUS_M,
  ROOF_DEPTH_M,
  ROOF_WIDTH_M,
  type DesignKind,
} from "./design-overlay.ts";

/**
 * Ground placement for design objects. Coordinates are the unexaggerated
 * local terrain frame. A downward sample uses the highest surface at (x, z).
 *
 * W2 seating: sample the terrain under the object's footprint, fit a plane,
 * and tilt the object to that plane so the edges sit on the slope instead of
 * floating or sinking. The overlay file still stores only x, y, z, yaw, and
 * scale; tilt is derived from the mesh when the object is drawn.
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

export interface GroundSeat {
  readonly y: number;
  /** Rotation around local +X, radians. Aligns the base with the fitted plane. */
  readonly pitch: number;
  /** Rotation around local +Z, radians. */
  readonly roll: number;
  readonly slopeX: number;
  readonly slopeZ: number;
}

export interface FootprintSample {
  readonly dx: number;
  readonly dz: number;
}

const FLAT_SEAT: GroundSeat = { y: 0, pitch: 0, roll: 0, slopeX: 0, slopeZ: 0 };

/** Roof posts sit just inside the deck, in unscaled meters. */
export function roofPostOffsets(scale: number): FootprintSample[] {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const hx = (ROOF_WIDTH_M / 2 - 0.12) * safeScale;
  const hz = (ROOF_DEPTH_M / 2 - 0.12) * safeScale;
  return [
    { dx: -hx, dz: -hz },
    { dx: hx, dz: -hz },
    { dx: -hx, dz: hz },
    { dx: hx, dz: hz },
  ];
}

/** Horizontal offsets, in unscaled meters, covering the object's footprint. */
export function footprintSamples(kind: DesignKind, scale: number): FootprintSample[] {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  if (kind === "roof") {
    const hx = (ROOF_WIDTH_M * safeScale) / 2;
    const hz = (ROOF_DEPTH_M * safeScale) / 2;
    const samples: FootprintSample[] = [{ dx: 0, dz: 0 }, ...roofPostOffsets(safeScale)];
    for (const dx of [-hx, -hx / 2, 0, hx / 2, hx]) {
      for (const dz of [-hz, -hz / 2, 0, hz / 2, hz]) {
        samples.push({ dx, dz });
      }
    }
    return samples;
  }
  const radius = (kind === "firepit" ? FIREPIT_RADIUS_M : PLANT_FOOTPRINT_RADIUS_M) * safeScale;
  const samples: FootprintSample[] = [{ dx: 0, dz: 0 }];
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    samples.push({ dx: Math.cos(angle) * radius, dz: Math.sin(angle) * radius });
  }
  return samples;
}

export function designFootprintRadius(kind: DesignKind, scale: number): number {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  if (kind === "roof") {
    return (Math.hypot(ROOF_WIDTH_M, ROOF_DEPTH_M) * safeScale) / 2;
  }
  if (kind === "firepit") return FIREPIT_RADIUS_M * safeScale;
  return PLANT_FOOTPRINT_RADIUS_M * safeScale;
}

function rotateYaw(dx: number, dz: number, yaw: number): FootprintSample {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { dx: dx * c + dz * s, dz: -dx * s + dz * c };
}

/**
 * Fit y = a + b x + c z to the sampled points. Returns null when the samples
 * cannot define a plane.
 */
export function fitGroundPlane(
  points: readonly { x: number; y: number; z: number }[],
): { y: number; slopeX: number; slopeZ: number } | null {
  if (points.length < 3) return null;
  let sumX = 0;
  let sumZ = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumZZ = 0;
  let sumXZ = 0;
  let sumXY = 0;
  let sumZY = 0;
  for (const point of points) {
    sumX += point.x;
    sumZ += point.z;
    sumY += point.y;
    sumXX += point.x * point.x;
    sumZZ += point.z * point.z;
    sumXZ += point.x * point.z;
    sumXY += point.x * point.y;
    sumZY += point.z * point.y;
  }
  const n = points.length;
  const mx = sumX / n;
  const mz = sumZ / n;
  const my = sumY / n;
  const cxx = sumXX - n * mx * mx;
  const czz = sumZZ - n * mz * mz;
  const cxz = sumXZ - n * mx * mz;
  const cxy = sumXY - n * mx * my;
  const czy = sumZY - n * mz * my;
  const det = cxx * czz - cxz * cxz;
  if (Math.abs(det) < EPS) {
    return { y: my, slopeX: 0, slopeZ: 0 };
  }
  const slopeX = (cxy * czz - czy * cxz) / det;
  const slopeZ = (czy * cxx - cxy * cxz) / det;
  if (!Number.isFinite(slopeX) || !Number.isFinite(slopeZ)) return null;
  return { y: my, slopeX, slopeZ };
}

export function seatFromPlane(plane: { y: number; slopeX: number; slopeZ: number }): GroundSeat {
  const slopeX = plane.slopeX;
  const slopeZ = plane.slopeZ;
  // Local +Y should follow the terrain normal (-slopeX, 1, -slopeZ).
  const roll = Math.atan(slopeX);
  const pitch = Math.atan(-slopeZ);
  return {
    y: plane.y,
    pitch: Number.isFinite(pitch) ? pitch : 0,
    roll: Number.isFinite(roll) ? roll : 0,
    slopeX,
    slopeZ,
  };
}

/** Height of the seated base at a local offset, before exaggeration. */
export function heightOnSeat(seat: GroundSeat, dx: number, dz: number): number {
  return seat.y + seat.slopeX * dx + seat.slopeZ * dz;
}

export function flatSeat(y: number): GroundSeat {
  return { ...FLAT_SEAT, y };
}

/**
 * Seat an object on the terrain under its footprint. `sampleY` returns the
 * unexaggerated terrain height, or null when the sample misses the mesh.
 */
export function seatOnGround(
  x: number,
  z: number,
  kind: DesignKind,
  scale: number,
  rotationY: number,
  sampleY: (sampleX: number, sampleZ: number) => number | null,
): GroundSeat | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const yaw = Number.isFinite(rotationY) ? rotationY : 0;
  const hits: { x: number; y: number; z: number }[] = [];
  for (const sample of footprintSamples(kind, scale)) {
    const offset = rotateYaw(sample.dx, sample.dz, yaw);
    const sampleX = x + offset.dx;
    const sampleZ = z + offset.dz;
    const y = kind === "roof" ? sampleGroundNear(sampleX, sampleZ, sampleY) : sampleY(sampleX, sampleZ);
    if (y === null || !Number.isFinite(y)) continue;
    hits.push({ x: offset.dx, y, z: offset.dz });
  }
  if (hits.length === 0) return null;
  if (hits.length < 3) {
    const center = hits.find((hit) => hit.x === 0 && hit.z === 0) ?? hits[0];
    return center ? flatSeat(center.y) : null;
  }
  const plane = fitGroundPlane(hits);
  if (plane === null) return null;
  return seatFromPlane(plane);
}

const NEAR_GROUND_RADII = [0.04, 0.06, 0.08, 0.1, 0.13, 0.16, 0.2, 0.26, 0.34, 0.44, 0.56, 0.7, 0.88, 1.1, 1.4, 1.75, 2.2];
const NEAR_GROUND_ANGLES = 48;

/**
 * Sample the surface, then the nearest valid ground when the mesh has a hole.
 * The first ring that hits is not enough: on a slope the first sample can sit
 * well above or below the closest rim of the hole.
 * Direct hits stay unchanged so seating on solid ground does not move.
 */
export function sampleGroundNear(
  x: number,
  z: number,
  sampleY: (sampleX: number, sampleZ: number) => number | null,
): number | null {
  const direct = sampleY(x, z);
  if (direct !== null && Number.isFinite(direct)) return direct;
  let bestY: number | null = null;
  let bestX = x;
  let bestZ = z;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const radius of NEAR_GROUND_RADII) {
    if (bestY !== null && radius > bestDist + 1e-6) break;
    for (let i = 0; i < NEAR_GROUND_ANGLES; i += 1) {
      const angle = (i / NEAR_GROUND_ANGLES) * Math.PI * 2;
      const sampleX = x + Math.cos(angle) * radius;
      const sampleZ = z + Math.sin(angle) * radius;
      const y = sampleY(sampleX, sampleZ);
      if (y === null || !Number.isFinite(y)) continue;
      const dist = Math.hypot(sampleX - x, sampleZ - z);
      if (dist + 1e-9 < bestDist) {
        bestDist = dist;
        bestY = y;
        bestX = sampleX;
        bestZ = sampleZ;
      }
    }
  }
  if (bestY === null) return null;
  // Walk back toward the hole so the post sits on the closest rim, not the first ring.
  let rimY = bestY;
  let rimX = bestX;
  let rimZ = bestZ;
  for (let step = 1; step <= 16; step += 1) {
    const t = 1 - step / 17;
    const sampleX = x + (bestX - x) * t;
    const sampleZ = z + (bestZ - z) * t;
    const y = sampleY(sampleX, sampleZ);
    if (y === null || !Number.isFinite(y)) break;
    rimY = y;
    rimX = sampleX;
    rimZ = sampleZ;
  }
  // Local refine around the walked-back rim. The neighborhood stays fixed so the
  // search cannot walk downhill along a slope. Solid-ground hits never reach here.
  const originX = rimX;
  const originZ = rimZ;
  let rimDist = Math.hypot(rimX - x, rimZ - z);
  for (let dx = -0.12; dx <= 0.12 + 1e-9; dx += 0.03) {
    for (let dz = -0.12; dz <= 0.12 + 1e-9; dz += 0.03) {
      const sampleX = originX + dx;
      const sampleZ = originZ + dz;
      const y = sampleY(sampleX, sampleZ);
      if (y === null || !Number.isFinite(y)) continue;
      const dist = Math.hypot(sampleX - x, sampleZ - z);
      if (dist + 1e-9 < rimDist) {
        rimDist = dist;
        rimY = y;
        rimX = sampleX;
        rimZ = sampleZ;
      }
    }
  }
  return rimY;
}

/**
 * Local post length so a roof post reaches the terrain under its foot.
 * `groundLocalY` is the terrain height in the roof group's local frame.
 */
export function roofPostLength(baseHeight: number, groundLocalY: number): number {
  if (!Number.isFinite(baseHeight) || baseHeight <= 0) return 0.4;
  if (!Number.isFinite(groundLocalY)) return baseHeight;
  return Math.max(0.35, baseHeight - groundLocalY);
}
