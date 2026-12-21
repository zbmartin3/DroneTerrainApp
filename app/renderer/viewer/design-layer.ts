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
  leafCardTexture,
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

function noise3(x: number, y: number, z: number, seed: number): number {
  return hash(seed + x * 12.9898 + y * 78.233 + z * 37.719);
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

function fieldstoneGeometry(seed: number, radius: number): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(radius, 2);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const n1 = noise3(x * 7.1, y * 7.1, z * 7.1, seed);
    const n2 = noise3(x * 16.4, y * 16.4, z * 16.4, seed + 3);
    const n3 = noise3(x * 31.2, y * 31.2, z * 31.2, seed + 9);
    const lump = 0.78 + n1 * 0.34 + n2 * 0.12 + n3 * 0.05;
    const flatten = y < 0 ? 0.58 : 0.9;
    position.setXYZ(i, x * lump * (0.92 + n2 * 0.16), y * flatten * lump, z * lump * (0.88 + n1 * 0.18));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function logGeometry(seed: number, length: number, radiusA: number, radiusB: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radiusA, radiusB, length, 18, 8, false);
  const position = geometry.getAttribute("position");
  const half = length / 2;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const radial = Math.hypot(x, z);
    if (radial < 1e-5) continue;
    const angle = Math.atan2(z, x);
    const ridge = 1 + Math.sin(angle * 6 + seed) * 0.14 + (hash(seed + i * 0.37) - 0.5) * 0.12;
    const along = (y + half) / length;
    const taper = 1 + Math.sin(along * Math.PI) * 0.04;
    position.setX(i, Math.cos(angle) * radial * ridge * taper);
    position.setZ(i, Math.sin(angle) * radial * ridge * taper);
  }
  position.needsUpdate = true;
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

function bentLeafGeometry(width: number, height: number, bend: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(width, height, 2, 4);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    const t = (y + height / 2) / height;
    position.setZ(i, Math.sin(t * Math.PI) * bend);
  }
  position.needsUpdate = true;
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
  const log = addMesh(group, logGeometry(seed, length, radiusA, radiusB), bark, [x, y, z], [
    Math.PI / 2,
    yaw,
    0.1 + hash(seed) * 0.18,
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
  const charLen = length * 0.55;
  const charred = addMesh(
    group,
    logGeometry(seed + 4, charLen, radiusA * 1.03, radiusB * 0.96),
    char,
    [x - dirX * (half - charLen / 2) * 0.22, y + 0.004, z - dirZ * (half - charLen / 2) * 0.22],
    [Math.PI / 2, yaw, 0.1],
  );
  charred.castShadow = false;
}

function flameMaterial(map: THREE.Texture | null, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: map ?? undefined,
    color: map ? 0xffffff : 0xff7a18,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function addFlameTongue(
  group: THREE.Group,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  yaw: number,
  width: number,
  height: number,
  tilt: number,
): THREE.Mesh {
  const tongue = addMesh(group, new THREE.PlaneGeometry(width, height), material, [x, y, z], [tilt, yaw, 0]);
  tongue.castShadow = false;
  tongue.receiveShadow = false;
  tongue.userData.flame = true;
  return tongue;
}

function firepit(): THREE.Group {
  const group = new THREE.Group();
  const stoneMaps = [stoneTexture(1.1), stoneTexture(2.4), stoneTexture(3.8), stoneTexture(5.2), stoneTexture(6.7)];
  const stoneRough = [stoneRoughnessTexture(1.1), stoneRoughnessTexture(2.4), stoneRoughnessTexture(3.8)];
  const stones = stoneMaps.map((map, index) => {
    const material = standardMap(map, 0x6e675c, {
      roughness: 0.94,
      metalness: 0.03,
      roughnessMap: stoneRough[index % stoneRough.length] ?? undefined,
    });
    if (!map) material.color.set(0x6e675c);
    return material;
  });
  const ringRadius = FIREPIT_RADIUS_M - 0.1;
  for (let i = 0; i < 14; i += 1) {
    const angle = (i / 14) * Math.PI * 2 + hash(i) * 0.1;
    const radius = 0.095 + hash(i + 3) * 0.06;
    const gap = 0.01 + hash(i + 6) * 0.022;
    addMesh(
      group,
      fieldstoneGeometry(i + 1, radius),
      stones[i % stones.length] ?? stones[0]!,
      [Math.cos(angle) * (ringRadius + gap), radius * 0.58, Math.sin(angle) * (ringRadius + gap)],
      [hash(i) * 0.7, angle, hash(i + 4) * 0.55],
    );
  }
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2 + 0.18;
    const radius = 0.068 + hash(i + 20) * 0.038;
    addMesh(
      group,
      fieldstoneGeometry(i + 40, radius),
      stones[(i + 2) % stones.length] ?? stones[0]!,
      [Math.cos(angle) * (ringRadius - 0.03), 0.195 + hash(i) * 0.03, Math.sin(angle) * (ringRadius - 0.03)],
      [0.2, angle, 0.16],
    );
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

  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xff6a22,
    emissive: 0xff4a10,
    emissiveIntensity: 2.8,
    roughness: 0.45,
  });
  for (let i = 0; i < 14; i += 1) {
    const angle = hash(i + 2) * Math.PI * 2;
    const reach = hash(i + 5) * 0.22;
    const ember = addMesh(
      group,
      new THREE.SphereGeometry(0.016 + hash(i) * 0.018, 7, 6),
      emberMat,
      [Math.cos(angle) * reach, 0.135, Math.sin(angle) * reach],
    );
    ember.castShadow = false;
    ember.userData.ember = true;
  }

  const bark = standardMap(barkTexture(4.2), 0x5a3a22, { roughness: 0.92 });
  if (!bark.map) bark.color.set(0x5a3a22);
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
    emissive: 0x3a1208,
    emissiveIntensity: 0.35,
  });
  if (!char.map) char.color.set(0x1c1612);
  addLog(group, bark, ends[0]!, char, 0.15, 0.178, 0.04, 0.42, 0.48, 0.048, 0.062, 1.2);
  addLog(group, bark, ends[1]!, char, -0.14, 0.172, -0.05, 1.18, 0.46, 0.044, 0.06, 2.4);
  addLog(group, bark, ends[2]!, char, 0.02, 0.192, 0.12, 2.15, 0.42, 0.04, 0.056, 3.6);
  addLog(group, bark, ends[0]!, char, -0.03, 0.214, -0.11, 0.68, 0.4, 0.038, 0.052, 4.8);

  const flameMaps = [fireTexture(1.1), fireTexture(2.4), fireTexture(3.8), fireTexture(5.2)];
  const flames = flameMaps.map((map, index) => flameMaterial(map, 0.78 - index * 0.04));
  addFlameTongue(group, flames[0]!, 0.01, 0.52, 0.0, 0.12, 0.34, 0.7, 0.04);
  addFlameTongue(group, flames[1]!, -0.02, 0.5, 0.015, 1.15, 0.3, 0.62, -0.06);
  addFlameTongue(group, flames[2]!, 0.025, 0.49, -0.02, 2.2, 0.28, 0.58, 0.08);
  addFlameTongue(group, flames[3]!, -0.01, 0.48, 0.02, 0.7, 0.26, 0.52, 0.1);
  addFlameTongue(group, flames[0]!, 0.02, 0.5, -0.015, 0.5, 0.22, 0.48, 0.05);
  addFlameTongue(group, flames[1]!, -0.025, 0.49, 0.02, 1.7, 0.2, 0.44, -0.04);
  addFlameTongue(group, flames[2]!, 0.0, 0.46, 0.0, 2.5, 0.16, 0.36, 0.02);

  const glowMap = glowTexture();
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap ?? undefined,
      color: glowMap ? 0xffffff : 0xff8a32,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.scale.set(0.72, 0.55, 1);
  glow.position.set(0, 0.34, 0);
  glow.userData.fireGlow = true;
  group.add(glow);

  const light = new THREE.PointLight(0xff8a32, 7.2, 8.4, 2);
  light.position.set(0, 0.5, 0);
  light.castShadow = false;
  light.userData.fireLight = true;
  group.add(light);
  const fill = new THREE.PointLight(0xffb060, 2.4, 3.6, 2);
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
    leafCardTexture(1.2),
    leafCardTexture(2.8),
    leafCardTexture(4.1),
    leafCardTexture(5.6),
    leafCardTexture(7.3),
    leafCardTexture(8.9),
  ];
  const leafMats = leafMaps.map((map, index) => {
    const tints = [0xffffff, 0xf2f6d8, 0xe4efc4, 0xd8e8b0, 0xf6f0c8, 0xcfe0a4];
    return new THREE.MeshLambertMaterial({
      map: map ?? undefined,
      color: map ? (tints[index] ?? 0xffffff) : 0x3f7a30,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.22,
      depthWrite: true,
    });
  });

  for (let i = 0; i < 168; i += 1) {
    const angle = hash(i + 1) * Math.PI * 2;
    const reach = 0.06 + hash(i + 4) * 0.74;
    const y = 1.18 + hash(i + 7) * 1.12;
    const leaf = addMesh(
      group,
      bentLeafGeometry(0.22 + hash(i) * 0.18, 0.28 + hash(i + 2) * 0.2, 0.03 + hash(i + 6) * 0.05),
      leafMats[i % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * reach, y, Math.sin(angle) * reach],
      [0.2 + hash(i) * 1.3, angle + hash(i + 3), 0.12 + hash(i + 5) * 1.0],
    );
    leaf.castShadow = true;
  }
  for (let i = 0; i < 36; i += 1) {
    const angle = (i / 36) * Math.PI * 2;
    addMesh(
      group,
      bentLeafGeometry(0.2, 0.26, 0.04),
      leafMats[(i + 3) % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * 0.18, 1.12 + hash(i) * 0.28, Math.sin(angle) * 0.18],
      [0.65, angle, 0.3],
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
      child.scale.set(1 + sway, pulse, 1);
      child.rotation.z = sway * 0.6;
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
        child.material.opacity = 0.62 + Math.sin(t * 13 + child.id) * 0.12;
      }
    }
    if (child.userData.fireGlow === true && child instanceof THREE.Sprite) {
      const pulse = 0.92 + Math.sin(t * 10) * 0.08;
      child.scale.set(0.72 * pulse, 0.55 * pulse, 1);
      const material = child.material;
      if (material instanceof THREE.SpriteMaterial) {
        material.opacity = 0.58 + Math.sin(t * 12) * 0.14;
      }
    }
    if (child.userData.ember === true && child instanceof THREE.Mesh) {
      const material = child.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissiveIntensity = 2.1 + Math.sin(t * 9 + child.id) * 0.7;
      }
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
