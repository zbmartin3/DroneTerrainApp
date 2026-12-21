import * as THREE from "three";

import type { GroundSeat } from "../../shared/design-ground.ts";
import { roofPostLength } from "../../shared/design-ground.ts";
import {
  FIREPIT_RADIUS_M,
  PLANT_CANOPY_RADIUS_M,
  ROOF_DEPTH_M,
  ROOF_HEIGHT_M,
  ROOF_WIDTH_M,
  type DesignKind,
  type DesignObject,
} from "../../shared/design-overlay.ts";
import { designKindLabel } from "../../shared/design-readout.ts";
import {
  ashTexture,
  barkTexture,
  bowlInteriorTexture,
  brokenEndTexture,
  charredBarkTexture,
  contactShadowTexture,
  fireTexture,
  glowTexture,
  leafSurfaceTexture,
  metalRoughnessTexture,
  shingleTexture,
  standardMap,
  stoneRoughnessTexture,
  stoneTexture,
  weatheredMetalTexture,
  woodTexture,
} from "./design-materials.ts";

export const DESIGN_OBJECT_NAME = "design-object";
export const DESIGN_MARKER_NAME = "design-ground-marker";
export const DESIGN_ROOF_POST_NAME = "design-roof-post";
export { designKindLabel };

const ROOF_POST_HEIGHT = ROOF_HEIGHT_M - 0.35;

function hash(seed: number): number {
  const x = Math.sin(seed * 91.7 + 17.3) * 23421.631;
  return x - Math.floor(x);
}

function addMesh(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  position: readonly [number, number, number],
  rotation: readonly [number, number, number] = [0, 0, 0],
  scale: readonly [number, number, number] = [1, 1, 1],
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function fieldstoneGeometry(seed: number, radius: number): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(radius, 22, 16);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const squashX = 0.62 + hash(seed) * 0.7;
  const squashY = 0.5 + hash(seed + 1) * 0.26;
  const squashZ = 0.58 + hash(seed + 2) * 0.72;
  const fx = hash(seed + 3) * 2 - 1;
  const fy = 0.25 + hash(seed + 4) * 0.75;
  const fz = hash(seed + 5) * 2 - 1;
  const flen = Math.hypot(fx, fy, fz) || 1;
  const gx = hash(seed + 6) * 2 - 1;
  const gy = hash(seed + 7) * 2 - 1;
  const gz = 0.2 + hash(seed + 8);
  const glen = Math.hypot(gx, gy, gz) || 1;
  const secondFlat = hash(seed + 9) > 0.45;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    let px = x * squashX;
    let py = y * squashY;
    let pz = z * squashZ;
    const facing = nx * (fx / flen) + ny * (fy / flen) + nz * (fz / flen);
    const flatten = smoothstep(0.2, 0.92, facing);
    const pull = 1 - flatten * 0.22;
    px *= pull;
    py *= pull;
    pz *= pull;
    if (secondFlat) {
      const facing2 = nx * (gx / glen) + ny * (gy / glen) + nz * (gz / glen);
      const flatten2 = smoothstep(0.45, 0.95, facing2);
      const pull2 = 1 - flatten2 * 0.12;
      px *= pull2;
      py *= pull2;
      pz *= pull2;
    }
    const swell = 1 + Math.sin(nx * 1.7 + seed) * Math.cos(nz * 1.35 + seed * 1.3) * 0.04;
    px *= swell;
    py *= swell;
    pz *= swell;
    if (py < 0) py *= 0.72;
    position.setXYZ(i, px, py, pz);
    const underside = py < radius * 0.05 ? 0.62 + 0.38 * Math.min(1, (py / radius + 1) * 0.55) : 0.96;
    colors[i * 3] = underside;
    colors[i * 3 + 1] = underside * 0.98;
    colors[i * 3 + 2] = underside * 0.94;
  }
  position.needsUpdate = true;
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function logGeometry(
  seed: number,
  length: number,
  radiusA: number,
  radiusB: number,
  bend = 0.07,
): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radiusA, radiusB, length, 22, 16, false);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const half = length / 2;
  const bendX = (hash(seed) - 0.5) * bend;
  const bendZ = (hash(seed + 1.7) - 0.5) * bend;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const along = (y + half) / length;
    const radial = Math.hypot(x, z);
    const curve = Math.sin(along * Math.PI);
    const ox = bendX * curve * length;
    const oz = bendZ * curve * length;
    const knotAt = 0.28 + hash(seed + 5) * 0.44;
    const knotSpan = (along - knotAt) * 6.2;
    const knot = Math.exp(-(knotSpan * knotSpan)) * (0.05 + hash(seed + 6) * 0.07);
    if (radial < 1e-5) {
      position.setXYZ(i, ox, y, oz);
    } else {
      const angle = Math.atan2(z, x);
      const grain = (hash(seed + Math.round(along * 14) * 3 + Math.round(angle * 2)) - 0.5) * 0.035;
      const swell = 1 + Math.sin(along * Math.PI) * (0.03 + hash(seed + 4) * 0.06) + knot + grain;
      position.setX(i, Math.cos(angle) * radial * swell + ox);
      position.setZ(i, Math.sin(angle) * radial * swell + oz);
    }
    // Char is strongest at the burning end (local -Y) and fades along the log.
    const char = Math.max(0, 1 - along / 0.38);
    const shade = 1 - char * 0.72;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade * (1 - char * 0.12);
    colors[i * 3 + 2] = shade * (1 - char * 0.18);
  }
  position.needsUpdate = true;
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function brokenEndGeometry(seed: number, radius: number): THREE.BufferGeometry {
  const geometry = new THREE.CircleGeometry(radius, 18);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const r = Math.hypot(x, y);
    if (r < 1e-5) {
      position.setZ(i, (hash(seed) - 0.5) * radius * 0.18);
      continue;
    }
    const jag = 0.62 + hash(seed + i * 1.9) * 0.55;
    const chip = (hash(seed + i * 3.1) - 0.35) * radius * 0.7;
    position.setXYZ(i, x * jag, y * jag, chip);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function leafVolumeGeometry(width: number, height: number, seed: number): THREE.BufferGeometry {
  const rows = 14;
  const cols = 8;
  const bend = 0.018 + hash(seed + 2) * 0.028;
  const twist = (hash(seed + 4) - 0.5) * 0.55;
  const asym = 0.72 + hash(seed + 6) * 0.56;
  const lance = hash(seed + 7);
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfWidth = (t: number, side: number): number => {
    const oval = Math.pow(Math.sin(Math.PI * Math.max(0.04, Math.min(0.98, t))), 0.72);
    const spear = Math.sin(Math.PI * Math.pow(t, 0.78)) * (1.08 - t * 0.45);
    const profile = lance > 0.55 ? spear : oval * (0.82 + 0.18 * (1 - t));
    const row = Math.round(t * rows);
    const serration =
      1 + Math.sin(t * (7 + hash(seed + 5) * 5) + seed + side) * 0.08 + (hash(seed + row * 3 + side * 2) - 0.5) * 0.14;
    const sideScale = side < 0 ? asym : 2 - asym;
    return width * 0.5 * Math.max(0.02, profile) * serration * sideScale;
  };
  for (let r = 0; r <= rows; r += 1) {
    const t = r / rows;
    const y = -height * 0.5 + t * height;
    const left = halfWidth(t, -1);
    const right = halfWidth(t, 1);
    for (let c = 0; c <= cols; c += 1) {
      const u = c / cols;
      const x = -left + (left + right) * u;
      const curl = Math.sin(t * Math.PI) * bend * height + x * twist * 0.12;
      const ribU = (u - 0.5) * 5.2;
      const rib = Math.exp(-(ribU * ribU)) * Math.min(width, height) * 0.04;
      positions.push(x, y, curl + rib);
      uvs.push(u, t);
      const yellow = hash(seed + 8);
      const edge = Math.abs(u - 0.5) * 2;
      const shadeU = (u - 0.5) * 6;
      const ribShade = 1 - Math.exp(-(shadeU * shadeU)) * 0.16;
      const red = (0.32 + yellow * 0.55 + edge * 0.16 + (1 - t) * 0.05) * ribShade;
      const green = (0.62 + (1 - yellow) * 0.18 + hash(seed + 9) * 0.16) * ribShade;
      const blue = (0.1 + hash(seed + 10) * 0.08) * ribShade;
      colors.push(red, green, blue);
    }
  }
  const stride = cols + 1;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const a = r * stride + c;
      indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function flameRibbonGeometry(width: number, height: number, seed: number): THREE.BufferGeometry {
  const rows = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r <= rows; r += 1) {
    const t = r / rows;
    const y = t * height;
    const lean = Math.sin(t * 2.1 + seed) * width * 0.28 * t;
    const bow = Math.sin(t * Math.PI) * width * 0.16;
    positions.push(-width * 0.5 + lean, y, bow, width * 0.5 + lean, y, -bow * 0.35);
    uvs.push(0, t, 1, t);
  }
  for (let r = 0; r < rows; r += 1) {
    const a = r * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function sparkGeometry(seed: number, length: number): THREE.BufferGeometry {
  const geometry = new THREE.OctahedronGeometry(1, 0);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const sx = 0.28 + hash(seed) * 0.22;
  const sy = 1.15 + hash(seed + 1) * 0.7;
  const sz = 0.16 + hash(seed + 2) * 0.18;
  for (let i = 0; i < position.count; i += 1) {
    const jx = (hash(seed + i * 1.7) - 0.5) * 0.28;
    const jy = (hash(seed + i * 2.3) - 0.5) * 0.22;
    const jz = (hash(seed + i * 3.1) - 0.5) * 0.2;
    position.setXYZ(i, position.getX(i) * sx + jx, position.getY(i) * sy + jy, position.getZ(i) * sz + jz);
    const hot = position.getY(i) > 0 ? 1 : 0.55;
    colors[i * 3] = hot;
    colors[i * 3 + 1] = 0.22 + hot * 0.45;
    colors[i * 3 + 2] = 0.02;
  }
  position.needsUpdate = true;
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.scale(length, length, length);
  geometry.computeVertexNormals();
  return geometry;
}

function addContactShadow(group: THREE.Group, radius: number): void {
  const map = contactShadowTexture();
  const material = new THREE.MeshBasicMaterial({
    map: map ?? undefined,
    color: map ? 0xffffff : 0x000000,
    transparent: true,
    opacity: map ? 1 : 0.28,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 28), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.012;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = "design-contact-shadow";
  group.add(mesh);
}

function addGroundMarker(group: THREE.Group, footprintRadius: number): void {
  // Locator size stays large enough to find a true-scale object on the full site.
  const radius = Math.max(footprintRadius * 2.4, 8.5);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius + 0.55, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffd15a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.name = DESIGN_MARKER_NAME;
  ring.castShadow = false;
  group.add(ring);

  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, 16, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd15a }),
  );
  pin.position.y = 8;
  pin.name = DESIGN_MARKER_NAME;
  pin.castShadow = false;
  group.add(pin);

  const head = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.85, 0),
    new THREE.MeshBasicMaterial({ color: 0xfff1b0 }),
  );
  head.position.y = 16.6;
  head.name = DESIGN_MARKER_NAME;
  group.add(head);
}

export function setDesignMarkersVisible(root: THREE.Object3D, visible: boolean): void {
  root.traverse((child) => {
    if (child.name === DESIGN_MARKER_NAME) child.visible = visible;
  });
}

function addLog(
  group: THREE.Group,
  bark: THREE.Material,
  end: THREE.Material,
  char: THREE.Material,
  x: number,
  y: number,
  z: number,
  yaw: number,
  length: number,
  radiusA: number,
  radiusB: number,
  seed: number,
): void {
  const tilt = 0.08 + hash(seed) * 0.22;
  const log = addMesh(group, logGeometry(seed, length, radiusA, radiusB, 0.055 + hash(seed) * 0.07), bark, [x, y, z], [
    Math.PI / 2,
    yaw,
    tilt,
  ]);
  log.userData.log = true;
  const dirX = Math.sin(yaw);
  const dirZ = Math.cos(yaw);
  const half = length / 2;
  addMesh(group, brokenEndGeometry(seed + 1, radiusA * 0.98), end, [x + dirX * half, y, z + dirZ * half], [0, yaw, 0]);
  addMesh(group, brokenEndGeometry(seed + 2, radiusB * 0.98), char, [x - dirX * half, y, z - dirZ * half], [
    0,
    yaw + Math.PI,
    0,
  ]);
  const charLen = length * 0.22;
  const charred = addMesh(
    group,
    logGeometry(seed + 4, charLen, radiusA * 1.02, radiusB * 0.98, 0.02),
    char,
    [x - dirX * (half - charLen / 2), y + 0.003, z - dirZ * (half - charLen / 2)],
    [Math.PI / 2, yaw, tilt],
  );
  charred.castShadow = false;
}

function flameMaterial(seed: number, opacity: number): THREE.MeshBasicMaterial {
  const map = fireTexture(seed);
  return new THREE.MeshBasicMaterial({
    map: map ?? undefined,
    color: map ? 0xffffff : 0xff6a18,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function addFlameTongue(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  yaw: number,
  width: number,
  height: number,
  tilt: number,
  seed: number,
): THREE.Mesh {
  let primary: THREE.Mesh | null = null;
  for (let card = 0; card < 3; card += 1) {
    const material = flameMaterial(seed + card * 1.7, card === 0 ? 0.94 : 0.78);
    const tongue = addMesh(
      group,
      flameRibbonGeometry(width * (card === 2 ? 0.62 : 1), height * (card === 2 ? 0.78 : 1), seed + card),
      material,
      [x, y, z],
      [tilt, yaw + card * 1.05, 0],
    );
    tongue.castShadow = false;
    tongue.receiveShadow = false;
    tongue.userData.flame = true;
    if (!primary) primary = tongue;
  }
  return primary!;
}

function firepit(): THREE.Group {
  const group = new THREE.Group();
  const stoneTints = [0xffffff, 0xe4d2bc, 0xb7aea2, 0x8d877c, 0xd8c4a4, 0xa3ae90];
  const stoneRoughness = [0.96, 0.84, 0.91, 0.72, 0.98, 0.88];
  const stoneMaps = [stoneTexture(1.1), stoneTexture(2.4), stoneTexture(3.8), stoneTexture(5.2), stoneTexture(6.7), stoneTexture(8.1)];
  const stoneRough = [stoneRoughnessTexture(1.1), stoneRoughnessTexture(2.4), stoneRoughnessTexture(3.8), stoneRoughnessTexture(5.2)];
  const stones = stoneMaps.map((map, index) => {
    const material = standardMap(map, 0x6e675c, {
      roughness: stoneRoughness[index] ?? 0.9,
      metalness: 0.02,
      roughnessMap: stoneRough[index % stoneRough.length] ?? undefined,
      vertexColors: true,
    });
    material.color.set(map ? (stoneTints[index] ?? 0xffffff) : 0x6e675c);
    return material;
  });
  const stoneShadow = contactShadowTexture();
  const placed: Array<{ x: number; y: number; z: number; r: number }> = [];
  const addStoneContact = (sx: number, sy: number, sz: number, radius: number): void => {
    const material = new THREE.MeshBasicMaterial({
      map: stoneShadow ?? undefined,
      color: stoneShadow ? 0xffffff : 0x000000,
      transparent: true,
      opacity: stoneShadow ? 0.9 : 0.28,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.95, 16), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(sx, Math.max(0.012, sy - radius * 0.55), sz);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  };
  const addStone = (index: number, angle: number, radius: number, center: number, yLift: number): void => {
    const sx = Math.cos(angle) * center;
    const sy = radius * 0.55 + yLift;
    const sz = Math.sin(angle) * center;
    addMesh(
      group,
      fieldstoneGeometry(index + 1, radius),
      stones[index % stones.length] ?? stones[0]!,
      [sx, sy, sz],
      [(hash(index) - 0.5) * 0.4, angle + hash(index + 4) * 2.2, (hash(index + 2) - 0.5) * 0.4],
    );
    addStoneContact(sx, sy, sz, radius);
    placed.push({ x: sx, y: sy, z: sz, r: radius });
  };
  let angle = hash(2) * 0.5;
  let index = 0;
  while (angle < Math.PI * 2 - 0.2 && index < 18) {
    const large = hash(index + 3) > 0.7;
    const radius = large ? 0.105 + hash(index) * 0.04 : 0.048 + hash(index + 4) * 0.05;
    const center = FIREPIT_RADIUS_M - 0.03 - radius * (large ? 0.42 : 0.7);
    addStone(index, angle, radius, center, 0);
    angle += (radius * 2.05) / Math.max(0.2, center) + 0.05 + hash(index + 8) * 0.08;
    index += 1;
  }
  for (let i = 0; i < 8; i += 1) {
    const gapAngle = hash(i + 21) * Math.PI * 2;
    const radius = 0.04 + hash(i + 15) * 0.032;
    const center = FIREPIT_RADIUS_M - 0.16 - hash(i + 6) * 0.05;
    addStone(i + 40, gapAngle, radius, center, 0.06 + hash(i) * 0.05);
  }
  for (let a = 0; a < placed.length; a += 1) {
    for (let b = a + 1; b < placed.length; b += 1) {
      const left = placed[a]!;
      const right = placed[b]!;
      const dist = Math.hypot(left.x - right.x, left.z - right.z);
      if (dist > left.r + right.r + 0.03 || dist < 0.02) continue;
      const material = new THREE.MeshBasicMaterial({
        map: stoneShadow ?? undefined,
        color: stoneShadow ? 0xffffff : 0x000000,
        transparent: true,
        opacity: stoneShadow ? 0.75 : 0.3,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(Math.min(left.r, right.r) * 0.55, 12), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set((left.x + right.x) / 2, 0.016, (left.z + right.z) / 2);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
    }
  }

  const metalMap = weatheredMetalTexture();
  const metalRough = metalRoughnessTexture();
  const metal = standardMap(metalMap, 0x4a433c, {
    roughness: 0.72,
    metalness: 0.58,
    roughnessMap: metalRough ?? undefined,
  });
  if (!metal.map) metal.color.set(0x4a433c);
  const inner = standardMap(bowlInteriorTexture(), 0x4a4038, {
    roughness: 0.88,
    metalness: 0.22,
    side: THREE.DoubleSide,
    emissive: 0x9a3a10,
    emissiveIntensity: 0.32,
  });
  if (!inner.map) inner.color.set(0x4a4038);
  addMesh(group, new THREE.CylinderGeometry(0.4, 0.445, 0.21, 32, 1, true), metal, [0, 0.16, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.382, 0.398, 0.185, 32, 1, true), inner, [0, 0.168, 0]);
  const rim = addMesh(group, new THREE.TorusGeometry(0.428, 0.03, 12, 36), metal, [0, 0.272, 0], [Math.PI / 2, 0, 0]);
  rim.castShadow = true;
  const ash = standardMap(ashTexture(), 0x8a8176, { roughness: 1 });
  if (!ash.map) ash.color.set(0x9a9186);
  addMesh(group, new THREE.CircleGeometry(0.385, 28), ash, [0, 0.12, 0], [-Math.PI / 2, 0, 0]);
  addMesh(group, new THREE.CircleGeometry(0.4, 28), ash, [0, 0.07, 0], [-Math.PI / 2, 0, 0]);

  for (let i = 0; i < 14; i += 1) {
    const angle = hash(i + 2) * Math.PI * 2;
    const reach = hash(i + 5) * 0.22;
    const hot = hash(i + 9) > 0.45;
    const ember = addMesh(
      group,
      sparkGeometry(i + 3.2, 0.02 + hash(i) * 0.018),
      new THREE.MeshBasicMaterial({
        color: hot ? 0xff5a12 : 0xa33a12,
        vertexColors: true,
        toneMapped: false,
      }),
      [Math.cos(angle) * reach, 0.135, Math.sin(angle) * reach],
      [hash(i) * 2, hash(i + 1) * 2, hash(i + 2) * 2],
    );
    ember.castShadow = false;
    ember.userData.ember = true;
  }

  const barkMaps = [barkTexture(4.2), barkTexture(6.1), barkTexture(8.4), barkTexture(2.7)];
  const barks = barkMaps.map((map) => {
    const material = standardMap(map, 0x5a3a22, { roughness: 0.92, vertexColors: true });
    if (!map) material.color.set(0x5a3a22);
    return material;
  });
  const endMaps = [brokenEndTexture(1.4), brokenEndTexture(2.8), brokenEndTexture(4.1)];
  const ends = endMaps.map((map) => {
    const material = standardMap(map, 0xb08958, {
      roughness: 0.78,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.2,
    });
    if (!map) material.color.set(0xb08958);
    return material;
  });
  const char = standardMap(charredBarkTexture(), 0x1c1612, {
    roughness: 0.96,
    emissive: 0xe25822,
    emissiveIntensity: 0.62,
    vertexColors: true,
  });
  if (!char.map) char.color.set(0x1c1612);
  addLog(group, barks[0]!, ends[0]!, char, 0.15, 0.178, 0.04, 0.42, 0.52, 0.032, 0.078, 1.2);
  addLog(group, barks[1]!, ends[1]!, char, -0.14, 0.17, -0.05, 1.18, 0.48, 0.07, 0.042, 2.4);
  addLog(group, barks[2]!, ends[2]!, char, 0.02, 0.194, 0.12, 2.15, 0.4, 0.028, 0.06, 3.6);
  addLog(group, barks[3]!, ends[0]!, char, -0.03, 0.216, -0.11, 0.68, 0.36, 0.055, 0.034, 4.8);

  addFlameTongue(group, 0.07, 0.2, 0.03, 0.25, 0.11, 0.5, 0.14, 1.1);
  addFlameTongue(group, -0.075, 0.2, 0.045, 1.2, 0.09, 0.36, -0.18, 2.4);
  addFlameTongue(group, 0.015, 0.2, -0.07, 2.3, 0.1, 0.46, 0.2, 3.8);
  addFlameTongue(group, -0.02, 0.2, -0.015, 0.75, 0.07, 0.26, 0.1, 5.2);
  addFlameTongue(group, 0.085, 0.2, -0.04, 1.7, 0.06, 0.2, -0.16, 6.1);
  addFlameTongue(group, -0.08, 0.2, 0.015, 2.7, 0.055, 0.17, 0.18, 7.4);
  const core = addFlameTongue(group, 0.0, 0.2, 0.0, 0.4, 0.045, 0.28, 0.02, 8.2);
  core.userData.flameCore = true;

  for (let i = 0; i < 9; i += 1) {
    const spark = addMesh(
      group,
      sparkGeometry(i + 12.5, 0.012 + hash(i + 8) * 0.01),
      new THREE.MeshBasicMaterial({
        color: hash(i + 3) > 0.5 ? 0xffb020 : 0xff4a10,
        vertexColors: true,
        toneMapped: false,
      }),
      [(hash(i) - 0.5) * 0.12, 0.32 + hash(i + 2) * 0.2, (hash(i + 4) - 0.5) * 0.12],
      [hash(i) * 3, hash(i + 1) * 2, hash(i + 6)],
    );
    spark.castShadow = false;
    spark.userData.emberFly = true;
    spark.userData.emberBaseX = spark.position.x;
    spark.userData.emberBaseZ = spark.position.z;
    spark.userData.emberBaseY = spark.position.y;
  }

  const glowMap = glowTexture();
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap ?? undefined,
      color: glowMap ? 0xff7a28 : 0xff6a18,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  glow.scale.set(0.72, 0.48, 1);
  glow.position.set(0, 0.28, 0);
  glow.userData.fireGlow = true;
  group.add(glow);

  const light = new THREE.PointLight(0xff6a1a, 6.4, 8.4, 2);
  light.position.set(0, 0.42, 0);
  light.castShadow = false;
  light.userData.fireLight = true;
  group.add(light);
  const fill = new THREE.PointLight(0xff7a28, 2.8, 3.2, 2);
  fill.position.set(0, 0.24, 0);
  fill.userData.fireLight = true;
  group.add(fill);

  addContactShadow(group, FIREPIT_RADIUS_M + 0.22);
  addGroundMarker(group, FIREPIT_RADIUS_M);
  return group;
}

function plant(): THREE.Group {
  const group = new THREE.Group();
  const bark = standardMap(barkTexture(7.4), 0x5a3a22, { roughness: 0.93 });
  if (!bark.map) bark.color.set(0x5a3a22);
  const trunk = addMesh(group, logGeometry(9.1, 1.32, 0.055, 0.11), bark, [0, 0.66, 0]);
  trunk.userData.log = true;
  addMesh(group, logGeometry(9.4, 0.16, 0.09, 0.13), bark, [0, 0.08, 0]);
  const branches: Array<readonly [number, number, number, number, number, number, number]> = [
    [0.22, 1.22, 0.04, 0.12, 0, -0.82, 0.7],
    [-0.2, 1.18, -0.08, 0.16, 0.45, 0.88, 0.64],
    [0.05, 1.38, 0.22, -0.78, 0.12, 0.1, 0.58],
    [-0.06, 1.42, -0.2, 0.72, -0.2, -0.08, 0.52],
    [0.16, 1.52, -0.12, 0.2, 0.6, -0.7, 0.46],
    [-0.14, 1.58, 0.14, -0.15, -0.5, 0.75, 0.44],
  ];
  for (const [x, y, z, rx, ry, rz, len] of branches) {
    addMesh(group, logGeometry(x + y, len, 0.014, 0.03), bark, [x, y, z], [rx, ry, rz]);
  }

  const leafMaps = [
    leafSurfaceTexture(1.2),
    leafSurfaceTexture(2.8),
    leafSurfaceTexture(4.1),
    leafSurfaceTexture(5.6),
    leafSurfaceTexture(7.3),
    leafSurfaceTexture(8.9),
  ];
  const leafMats = leafMaps.map((map, index) => {
    const tints = [0x4f8f32, 0x7eac3c, 0x3d7a30, 0xc6d15a, 0x6aa338, 0xa4c24e];
    return new THREE.MeshLambertMaterial({
      map: map ?? undefined,
      color: tints[index] ?? 0x5f9a38,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
  });

  for (let i = 0; i < 260; i += 1) {
    const angle = hash(i + 1) * Math.PI * 2;
    const reach = 0.04 + Math.pow(hash(i + 4), 0.72) * 0.8;
    const y = 1.12 + Math.pow(hash(i + 7), 0.85) * 1.22;
    const leaf = addMesh(
      group,
      leafVolumeGeometry(0.08 + hash(i) * 0.12, 0.12 + hash(i + 2) * 0.16, i + 0.4),
      leafMats[i % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * reach, y, Math.sin(angle) * reach],
      [0.1 + hash(i) * 1.4, angle + hash(i + 3) * 2, hash(i + 5) * 1.6],
    );
    leaf.castShadow = true;
  }
  for (let i = 0; i < 48; i += 1) {
    const angle = (i / 48) * Math.PI * 2 + hash(i) * 0.2;
    addMesh(
      group,
      leafVolumeGeometry(0.09 + hash(i) * 0.06, 0.14 + hash(i + 2) * 0.08, i + 20),
      leafMats[(i + 3) % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * (0.1 + hash(i + 3) * 0.12), 1.08 + hash(i) * 0.36, Math.sin(angle) * (0.1 + hash(i + 4) * 0.12)],
      [0.4 + hash(i) * 0.6, angle, 0.2 + hash(i + 1)],
    );
  }

  addContactShadow(group, PLANT_CANOPY_RADIUS_M * 0.7);
  addGroundMarker(group, 0.55);
  return group;
}

function roof(): THREE.Group {
  const group = new THREE.Group();
  const wood = standardMap(woodTexture(), 0xb08958, { roughness: 0.72 });
  const shingles = standardMap(shingleTexture(), 0x8a4332, { roughness: 0.8 });
  shingles.color.set(0xc46a4a);
  const hx = ROOF_WIDTH_M / 2 - 0.12;
  const hz = ROOF_DEPTH_M / 2 - 0.12;
  const posts: Array<readonly [number, number]> = [
    [-hx, -hz],
    [hx, -hz],
    [-hx, hz],
    [hx, hz],
  ];
  for (const [x, z] of posts) {
    const post = addMesh(group, new THREE.BoxGeometry(0.12, ROOF_POST_HEIGHT, 0.12), wood, [x, ROOF_POST_HEIGHT / 2, z]);
    post.name = DESIGN_ROOF_POST_NAME;
    post.userData.roofPost = true;
    post.userData.postX = x;
    post.userData.postZ = z;
    post.userData.baseHeight = ROOF_POST_HEIGHT;
  }
  addMesh(group, new THREE.BoxGeometry(ROOF_WIDTH_M - 0.08, 0.1, 0.1), wood, [0, ROOF_HEIGHT_M - 0.38, -hz]);
  addMesh(group, new THREE.BoxGeometry(ROOF_WIDTH_M - 0.08, 0.1, 0.1), wood, [0, ROOF_HEIGHT_M - 0.38, hz]);
  addMesh(group, new THREE.BoxGeometry(0.1, 0.1, ROOF_DEPTH_M - 0.08), wood, [-hx, ROOF_HEIGHT_M - 0.38, 0]);
  addMesh(group, new THREE.BoxGeometry(0.1, 0.1, ROOF_DEPTH_M - 0.08), wood, [hx, ROOF_HEIGHT_M - 0.38, 0]);

  const pitch = 0.42;
  const halfDepth = ROOF_DEPTH_M / 2 + 0.18;
  const slopeLen = halfDepth / Math.cos(pitch);
  addMesh(
    group,
    new THREE.BoxGeometry(ROOF_WIDTH_M + 0.28, 0.06, slopeLen),
    shingles,
    [0, ROOF_HEIGHT_M - 0.08, -halfDepth / 2],
    [pitch, 0, 0],
  );
  addMesh(
    group,
    new THREE.BoxGeometry(ROOF_WIDTH_M + 0.28, 0.06, slopeLen),
    shingles,
    [0, ROOF_HEIGHT_M - 0.08, halfDepth / 2],
    [-pitch, 0, 0],
  );
  addMesh(group, new THREE.BoxGeometry(ROOF_WIDTH_M + 0.32, 0.08, 0.1), wood, [0, ROOF_HEIGHT_M + 0.16, 0]);

  addContactShadow(group, Math.hypot(ROOF_WIDTH_M, ROOF_DEPTH_M) / 2);
  addGroundMarker(group, Math.max(ROOF_WIDTH_M, ROOF_DEPTH_M) / 2);
  return group;
}

export function createDesignObject(record: DesignObject): THREE.Group {
  const group = record.kind === "firepit" ? firepit() : record.kind === "plant" ? plant() : roof();
  group.name = DESIGN_OBJECT_NAME;
  group.userData.designId = record.id;
  group.userData.designKind = record.kind;
  applyDesignTransform(group, record);
  return group;
}

export function applyDesignTransform(group: THREE.Object3D, record: DesignObject, seat?: GroundSeat): void {
  const y = seat?.y ?? record.y;
  group.position.set(record.x, y, record.z);
  group.rotation.order = "YXZ";
  group.rotation.set(seat?.pitch ?? 0, record.rotation_y, seat?.roll ?? 0);
  group.scale.setScalar(record.scale);
  if (seat) group.userData.seat = seat;
}

/** Stretch each roof post so its foot meets the sampled terrain. */
export function seatRoofPosts(
  group: THREE.Object3D,
  overlay: THREE.Object3D,
  sampleY: (x: number, z: number) => number | null,
): void {
  group.updateMatrixWorld(true);
  overlay.updateMatrixWorld(true);
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || child.userData.roofPost !== true) return;
    const baseHeight = typeof child.userData.baseHeight === "number" ? child.userData.baseHeight : ROOF_POST_HEIGHT;
    const postX = typeof child.userData.postX === "number" ? child.userData.postX : child.position.x;
    const postZ = typeof child.userData.postZ === "number" ? child.userData.postZ : child.position.z;
    // A tilted roof moves the post foot in XZ as the post stretches, so reseat
    // until the foot sits on the sampled ground, including the nearest rim of a hole.
    for (let iter = 0; iter < 6; iter += 1) {
      if (iter === 0) {
        child.scale.set(1, 1, 1);
        child.position.set(postX, baseHeight / 2, postZ);
      }
      child.updateMatrixWorld(true);
      const bottomWorld = child.localToWorld(new THREE.Vector3(0, -baseHeight / 2, 0));
      const overlayLocal = overlay.worldToLocal(bottomWorld.clone());
      const groundY = sampleY(overlayLocal.x, overlayLocal.z);
      if (groundY === null || !Number.isFinite(groundY)) return;
      const groundWorld = overlay.localToWorld(new THREE.Vector3(overlayLocal.x, groundY, overlayLocal.z));
      const groundInGroup = group.worldToLocal(groundWorld.clone());
      const length = roofPostLength(baseHeight, groundInGroup.y);
      child.scale.set(1, length / baseHeight, 1);
      child.position.set(postX, groundInGroup.y + length / 2, postZ);
      child.updateMatrixWorld(true);
      const seatedBottom = child.localToWorld(new THREE.Vector3(0, -baseHeight / 2, 0));
      if (Math.abs(seatedBottom.y - groundWorld.y) < 0.004) break;
    }
  });
}

export function setDesignSelected(group: THREE.Object3D, selected: boolean): void {
  let ring = group.getObjectByName("design-selection-ring");
  if (!ring) {
    const kind = group.userData.designKind;
    const inner = kind === "roof" ? 2.35 : kind === "plant" ? 0.72 : 0.82;
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(inner, inner + 0.12, 40),
      new THREE.MeshBasicMaterial({
        color: 0x7ec8ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.05;
    mesh.name = "design-selection-ring";
    group.add(mesh);
    ring = mesh;
  }
  ring.visible = selected;
}

export function flickerDesignFlames(root: THREE.Object3D, timeMs: number): void {
  const t = timeMs * 0.001;
  root.traverse((child) => {
    if (child.userData.flame === true) {
      const pulse = 0.9 + Math.sin(t * 11 + child.id) * 0.1 + Math.sin(t * 19 + child.id * 0.3) * 0.05;
      const sway = Math.sin(t * 7 + child.id) * 0.04;
      child.scale.set(1 + sway, pulse, 1 + sway * 0.4);
      child.rotation.z = sway * 0.6;
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
        child.material.opacity = 0.78 + Math.sin(t * 13 + child.id) * 0.12;
      }
    }
    if (child.userData.emberFly === true && child instanceof THREE.Mesh) {
      const baseY = typeof child.userData.emberBaseY === "number" ? child.userData.emberBaseY : child.position.y;
      const baseX = typeof child.userData.emberBaseX === "number" ? child.userData.emberBaseX : child.position.x;
      const baseZ = typeof child.userData.emberBaseZ === "number" ? child.userData.emberBaseZ : child.position.z;
      const rise = ((t * 0.35 + child.id * 0.17) % 1) * 0.32;
      child.position.y = baseY + rise;
      child.position.x = baseX + Math.sin(t * 5 + child.id) * 0.012;
      child.position.z = baseZ + Math.cos(t * 4 + child.id) * 0.01;
      child.rotation.x = t * 1.6 + child.id;
      child.rotation.z = t * 2.1;
      const pulse = 0.7 + Math.sin(t * 14 + child.id) * 0.3;
      child.scale.setScalar(pulse);
    }
    if (child.userData.fireGlow === true && child instanceof THREE.Sprite) {
      const pulse = 0.92 + Math.sin(t * 10) * 0.08;
      child.scale.set(0.72 * pulse, 0.48 * pulse, 1);
      const material = child.material;
      if (material instanceof THREE.SpriteMaterial) {
        material.opacity = 0.62 + Math.sin(t * 12) * 0.12;
      }
    }
    if (child.userData.ember === true && child instanceof THREE.Mesh) {
      child.rotation.y = t * 0.8 + child.id;
    }
    if (child instanceof THREE.PointLight && child.userData.fireLight === true) {
      child.intensity = (child.distance > 6 ? 6.2 : 2.1) + Math.sin(t * 13) * 0.55 + Math.sin(t * 23) * 0.22;
    }
  });
}

function disposeMaterial(item: THREE.Material): void {
  const mapped = item as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.SpriteMaterial | THREE.MeshLambertMaterial;
  if ("map" in mapped && mapped.map) mapped.map.dispose();
  if (item instanceof THREE.MeshStandardMaterial) {
    if (item.roughnessMap) item.roughnessMap.dispose();
    if (item.emissiveMap) item.emissiveMap.dispose();
    if (item.normalMap) item.normalMap.dispose();
  }
  item.dispose();
}

export function disposeDesignObject(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (child instanceof THREE.Sprite) {
      disposeMaterial(child.material);
      return;
    }
    if (!(child instanceof THREE.Mesh) && !(child instanceof THREE.Line)) return;
    child.geometry.dispose();
    const material = child.material;
    const materials = Array.isArray(material) ? material : [material];
    for (const item of materials) disposeMaterial(item);
  });
}

export type { DesignKind };
