import assert from "node:assert/strict";
import test from "node:test";

import {
  FIREPIT_DIAMETER_M,
  emptyDesignOverlay,
  serializeDesignOverlay,
  validateDesignOverlay,
  type DesignOverlay,
} from "../shared/design-overlay.ts";
import {
  fitGroundPlane,
  followGround,
  footprintSamples,
  heightOnGround,
  heightOnSeat,
  roofPostLength,
  roofPostOffsets,
  sampleGroundNear,
  seatOnGround,
  snapToGround,
  type GroundTriangle,
} from "../shared/design-ground.ts";
import { designReadout } from "../shared/design-readout.ts";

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

test("PR #17 overlay JSON still validates without extra fields", () => {
  const saved = {
    version: 1,
    job_id: jobId,
    objects: [
      {
        id: "4604831c-75ec-4c25-81fd-4bdfd1165345",
        kind: "firepit",
        x: -6.155886324999181,
        y: -10.62087577705563,
        z: 6.581766122692159,
        rotation_y: 0,
        scale: 1,
      },
      {
        id: "4530d590-3432-4734-9951-0feb540a1dc0",
        kind: "plant",
        x: -36.60472268415046,
        y: -8.638360282613633,
        z: 10.546430611219648,
        rotation_y: 0,
        scale: 1,
      },
      {
        id: "85a2106a-f5cb-49ab-9661-11c6e0ae4faf",
        kind: "roof",
        x: 0.19804500693693594,
        y: -1.4812992303451722,
        z: 12.613923517137266,
        rotation_y: 0.5235987755982988,
        scale: 1.18,
      },
    ],
  };
  const parsed = validateDesignOverlay(saved, jobId);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value.objects.length, 3);
    assert.deepEqual(parsed.value.objects[0], saved.objects[0]);
    const roundTrip = JSON.parse(serializeDesignOverlay(parsed.value)) as { objects: unknown[] };
    assert.equal(roundTrip.objects.length, 3);
    assert.equal("pitch" in (roundTrip.objects[0] as object), false);
  }
  assert.ok(FIREPIT_DIAMETER_M >= 1.2 && FIREPIT_DIAMETER_M <= 1.5);
});

test("W2 seating tilts the footprint onto a slope instead of using only the center height", () => {
  const slope = 0.35;
  const sampleY = (x: number, _z: number): number => slope * x;
  const seat = seatOnGround(0, 0, "firepit", 1, 0, sampleY);
  assert.ok(seat);
  if (!seat) return;
  assert.ok(Math.abs(seat.y) < 1e-9);
  assert.ok(Math.abs(seat.slopeX - slope) < 1e-9);
  assert.ok(Math.abs(seat.roll - Math.atan(slope)) < 1e-9);
  const radius = FIREPIT_DIAMETER_M / 2;
  const downhill = heightOnSeat(seat, -radius, 0);
  const uphill = heightOnSeat(seat, radius, 0);
  assert.ok(Math.abs(downhill - sampleY(-radius, 0)) < 1e-9);
  assert.ok(Math.abs(uphill - sampleY(radius, 0)) < 1e-9);
  const centerOnlyError = Math.abs(0 - sampleY(radius, 0));
  assert.ok(centerOnlyError > 0.2);
  const seatedError = Math.abs(uphill - sampleY(radius, 0));
  assert.ok(seatedError < 1e-9);

  const roof = seatOnGround(2, -1, "roof", 1.18, 0.4, (x, z) => 0.2 * x - 0.15 * z);
  assert.ok(roof);
  if (!roof) return;
  for (const sample of footprintSamples("roof", 1.18)) {
    const c = Math.cos(0.4);
    const s = Math.sin(0.4);
    const dx = sample.dx * c + sample.dz * s;
    const dz = -sample.dx * s + sample.dz * c;
    const terrain = 0.2 * (2 + dx) - 0.15 * (-1 + dz);
    assert.ok(Math.abs(heightOnSeat(roof, dx, dz) - terrain) < 1e-8);
  }

  const plane = fitGroundPlane([
    { x: 0, y: 1, z: 0 },
    { x: 1, y: 1.2, z: 0 },
    { x: 0, y: 0.9, z: 1 },
  ]);
  assert.ok(plane);
  assert.equal(seatOnGround(0, 0, "plant", 1, 0, () => null), null);
});

test("W1 roof posts reach a slope even when a footprint sample misses the mesh", () => {
  const slope = Math.tan((27.8 * Math.PI) / 180);
  const sampleY = (x: number, z: number): number | null => {
    if (Math.hypot(x - 1.6, z - 1.2) < 0.05) return null;
    return slope * z;
  };
  const nearby = sampleGroundNear(1.6, 1.2, sampleY);
  assert.ok(nearby !== null);
  const seat = seatOnGround(0, 0, "roof", 1, 0, sampleY);
  assert.ok(seat);
  if (!seat) return;
  const tiltDeg = (Math.atan(Math.hypot(seat.slopeX, seat.slopeZ)) * 180) / Math.PI;
  assert.ok(tiltDeg > 24, `roof tilt ${tiltDeg} should follow the 27.8 deg slope`);
  for (const post of roofPostOffsets(1)) {
    const terrain = slope * post.dz;
    const seated = heightOnSeat(seat, post.dx, post.dz);
    const groundLocalY = terrain - seated;
    const length = roofPostLength(2.2, groundLocalY);
    const postBottom = seated + groundLocalY;
    assert.ok(Math.abs(postBottom - terrain) < 1e-9);
    assert.ok(length >= 2.2 - 0.08);
  }
});

test("sampleGroundNear leaves a solid-ground hit unchanged", () => {
  const sampleY = (x: number, z: number): number => 0.2 * x - 0.15 * z;
  assert.equal(sampleGroundNear(1.6, 1.2, sampleY), sampleY(1.6, 1.2));
  assert.equal(sampleGroundNear(-0.4, 0.8, sampleY), sampleY(-0.4, 0.8));
});

test("W1 posts over a mesh hole seat on the nearest valid ground", () => {
  const slope = Math.tan((27.8 * Math.PI) / 180);
  const holeX = 1.6;
  const holeZ = 1.2;
  const sampleY = (x: number, z: number): number | null => {
    if (Math.hypot(x - holeX, z - holeZ) < 1.05) return null;
    return slope * z;
  };
  assert.equal(sampleY(holeX, holeZ), null);
  const nearest = sampleGroundNear(holeX, holeZ, sampleY);
  assert.ok(nearest !== null);
  if (nearest === null) return;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestY = nearest;
  for (let i = 0; i < 180; i += 1) {
    const angle = (i / 180) * Math.PI * 2;
    for (let radius = 1.05; radius <= 1.4; radius += 0.01) {
      const x = holeX + Math.cos(angle) * radius;
      const z = holeZ + Math.sin(angle) * radius;
      const y = sampleY(x, z);
      if (y === null) continue;
      const dist = Math.hypot(x - holeX, z - holeZ);
      if (dist < bestDist - 1e-9) {
        bestDist = dist;
        bestY = y;
      }
    }
  }
  assert.ok(Math.abs(nearest - bestY) < 0.04, `nearest ground ${nearest} vs rim ${bestY}`);
});

test("W2 refused overlay save stays visible while an object is selected", () => {
  const selected = {
    id: "11111111-1111-4111-8111-111111111111",
    kind: "plant" as const,
    x: 0,
    y: 0,
    z: 0,
    rotation_y: 0,
    scale: 1,
  };
  const refused = designReadout(null, selected, "The design overlay could not be saved.");
  assert.equal(refused, "The design overlay could not be saved.");
  assert.equal(refused.includes("Plant selected"), false);
  const ok = designReadout(null, selected, "1 design object saved.");
  assert.match(ok, /Plant selected/);
});
