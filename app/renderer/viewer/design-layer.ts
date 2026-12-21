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
  charTexture,
  contactShadowTexture,
  cutWoodTexture,
  leafCardTexture,
  leafTexture,
  metalTexture,
  shingleTexture,
  standardMap,
  stoneTexture,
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
  material: THREE.Material,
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
  const geometry = new THREE.SphereGeometry(radius, 14, 10);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const lump = 0.74 + hash(seed + i * 1.7) * 0.42;
    const flatten = y < 0 ? 0.62 : 0.86;
    const ridge = 1 + Math.sin(seed + i * 0.7) * 0.08;
    position.setXYZ(
      i,
      x * lump * ridge,
      y * flatten * (0.82 + hash(seed + i + 4) * 0.28),
      z * (0.76 + hash(seed + i + 8) * 0.38),
    );
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function flameGeometry(seed: number, width: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const lean = (hash(seed) - 0.5) * width * 0.55;
  shape.moveTo(-width * 0.42, 0);
  shape.quadraticCurveTo(-width * 0.62, height * 0.28, -width * 0.28 + lean, height * 0.62);
  shape.quadraticCurveTo(-width * 0.08 + lean, height * 0.88, lean, height);
  shape.quadraticCurveTo(width * 0.22 + lean, height * 0.84, width * 0.34, height * 0.58);
  shape.quadraticCurveTo(width * 0.58, height * 0.26, width * 0.4, 0);
  shape.quadraticCurveTo(0, -height * 0.04, -width * 0.42, 0);
  const geometry = new THREE.ShapeGeometry(shape, 10);
  geometry.translate(0, -height * 0.08, 0);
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
  cut: THREE.Material,
  char: THREE.Material,
  x: number,
  y: number,
  z: number,
  yaw: number,
  length: number,
  radiusA: number,
  radiusB: number,
): void {
  const log = addMesh(group, new THREE.CylinderGeometry(radiusA, radiusB, length, 12), bark, [x, y, z], [
    Math.PI / 2,
    yaw,
    0.12 + hash(x + z) * 0.16,
  ]);
  log.userData.log = true;
  const dirX = Math.sin(yaw);
  const dirZ = Math.cos(yaw);
  const half = length / 2;
  addMesh(group, new THREE.CircleGeometry(radiusA * 0.96, 12), cut, [x + dirX * half, y, z + dirZ * half], [0, yaw, 0]);
  addMesh(group, new THREE.CircleGeometry(radiusB * 0.96, 12), cut, [x - dirX * half, y, z - dirZ * half], [
    0,
    yaw + Math.PI,
    0,
  ]);
  const charLen = length * 0.38;
  addMesh(
    group,
    new THREE.CylinderGeometry(radiusA * 1.02, radiusB * 0.92, charLen, 10),
    char,
    [x - dirX * (half - charLen / 2) * 0.15, y + 0.005, z - dirZ * (half - charLen / 2) * 0.15],
    [Math.PI / 2, yaw, 0.12],
  );
}

function flameMaterial(color: number, emissive: number, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: 2.4,
    roughness: 0.32,
    metalness: 0,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function addFlameTongue(
  group: THREE.Group,
  material: THREE.Material,
  seed: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  width: number,
  height: number,
  tilt: number,
): THREE.Mesh {
  const tongue = addMesh(group, flameGeometry(seed, width, height), material, [x, y, z], [tilt, yaw, 0]);
  tongue.castShadow = false;
  tongue.receiveShadow = false;
  tongue.userData.flame = true;
  return tongue;
}

function firepit(): THREE.Group {
  const group = new THREE.Group();
  const stoneMaps = [stoneTexture(1.1), stoneTexture(2.4), stoneTexture(3.8), stoneTexture(5.2)];
  const stoneColors = [0xc2b39a, 0xa89880, 0x8f8474, 0xb7a48c];
  const stones = stoneMaps.map((map, index) => {
    const material = standardMap(map, stoneColors[index] ?? 0xa89880, { roughness: 0.92, metalness: 0.02 });
    if (!map) material.color.set(stoneColors[index] ?? 0xa89880);
    return material;
  });
  const ringRadius = FIREPIT_RADIUS_M - 0.1;
  for (let i = 0; i < 13; i += 1) {
    const angle = (i / 13) * Math.PI * 2 + hash(i) * 0.08;
    const radius = 0.1 + hash(i + 3) * 0.055;
    const gap = 0.012 + hash(i + 6) * 0.02;
    addMesh(
      group,
      fieldstoneGeometry(i + 1, radius),
      stones[i % stones.length] ?? stones[0]!,
      [Math.cos(angle) * (ringRadius + gap), radius * 0.62, Math.sin(angle) * (ringRadius + gap)],
      [hash(i) * 0.5, angle, hash(i + 4) * 0.4],
    );
  }
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2 + 0.22;
    const radius = 0.07 + hash(i + 20) * 0.035;
    addMesh(
      group,
      fieldstoneGeometry(i + 40, radius),
      stones[(i + 1) % stones.length] ?? stones[0]!,
      [Math.cos(angle) * (ringRadius - 0.03), 0.2 + hash(i) * 0.03, Math.sin(angle) * (ringRadius - 0.03)],
      [0.15, angle, 0.12],
    );
  }

  const metal = standardMap(metalTexture(), 0x4a4642, { roughness: 0.48, metalness: 0.62 });
  if (!metal.map) metal.color.set(0x5a554e);
  const inner = standardMap(metalTexture(), 0x8a8176, { roughness: 0.7, metalness: 0.28, side: THREE.DoubleSide });
  if (!inner.map) inner.color.set(0x8a8176);
  addMesh(group, new THREE.CylinderGeometry(0.4, 0.44, 0.2, 28, 1, true), metal, [0, 0.16, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.385, 0.4, 0.18, 28, 1, true), inner, [0, 0.17, 0]);
  const rim = addMesh(group, new THREE.TorusGeometry(0.43, 0.028, 10, 32), metal, [0, 0.27, 0], [Math.PI / 2, 0, 0]);
  rim.castShadow = true;
  const ash = standardMap(ashTexture(), 0x8a8176, { roughness: 1 });
  if (!ash.map) ash.color.set(0x9a9186);
  addMesh(group, new THREE.CircleGeometry(0.385, 28), ash, [0, 0.12, 0], [-Math.PI / 2, 0, 0]);
  addMesh(group, new THREE.CircleGeometry(0.4, 28), ash, [0, 0.07, 0], [-Math.PI / 2, 0, 0]);

  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xff6a22,
    emissive: 0xff4a10,
    emissiveIntensity: 2.6,
    roughness: 0.45,
  });
  for (let i = 0; i < 11; i += 1) {
    const angle = hash(i + 2) * Math.PI * 2;
    const reach = hash(i + 5) * 0.22;
    const ember = addMesh(
      group,
      new THREE.SphereGeometry(0.018 + hash(i) * 0.016, 7, 6),
      emberMat,
      [Math.cos(angle) * reach, 0.135, Math.sin(angle) * reach],
    );
    ember.castShadow = false;
    ember.userData.ember = true;
  }

  const bark = standardMap(barkTexture(), 0x6a4528, { roughness: 0.9 });
  if (!bark.map) bark.color.set(0x6a4528);
  const cut = standardMap(cutWoodTexture(), 0xd7b07a, { roughness: 0.7, side: THREE.DoubleSide });
  if (!cut.map) cut.color.set(0xd7b07a);
  const char = standardMap(charTexture(), 0x1c1612, { roughness: 0.95 });
  if (!char.map) char.color.set(0x1c1612);
  addLog(group, bark, cut, char, 0.15, 0.175, 0.04, 0.42, 0.46, 0.04, 0.052);
  addLog(group, bark, cut, char, -0.14, 0.17, -0.05, 1.18, 0.44, 0.038, 0.05);
  addLog(group, bark, cut, char, 0.02, 0.19, 0.12, 2.15, 0.4, 0.034, 0.046);
  addLog(group, bark, cut, char, -0.03, 0.21, -0.11, 0.68, 0.38, 0.032, 0.044);

  const outer = flameMaterial(0xe24a10, 0xff4a08, 0.88);
  const mid = flameMaterial(0xff8a1c, 0xff7a12, 0.84);
  const core = flameMaterial(0xffd36a, 0xffe08a, 0.92);
  addFlameTongue(group, outer, 1.1, 0.02, 0.4, 0.0, 0.15, 0.3, 0.72, 0.06);
  addFlameTongue(group, outer, 2.2, -0.03, 0.39, 0.02, 1.2, 0.26, 0.64, -0.1);
  addFlameTongue(group, outer, 3.3, 0.04, 0.38, -0.03, 2.3, 0.24, 0.58, 0.12);
  addFlameTongue(group, outer, 3.8, -0.01, 0.37, 0.03, 0.85, 0.22, 0.5, 0.16);
  addFlameTongue(group, mid, 4.4, 0.03, 0.4, -0.02, 0.55, 0.18, 0.54, 0.08);
  addFlameTongue(group, mid, 5.5, -0.04, 0.39, 0.03, 1.75, 0.17, 0.5, -0.08);
  addFlameTongue(group, mid, 6.6, 0.0, 0.42, 0.01, 2.55, 0.15, 0.6, 0.02);
  addFlameTongue(group, core, 7.7, 0.01, 0.38, 0.0, 0.3, 0.12, 0.4, 0);
  addFlameTongue(group, core, 8.8, -0.015, 0.37, 0.01, 1.45, 0.1, 0.34, 0.04);
  addFlameTongue(group, core, 9.4, 0.0, 0.36, -0.01, 2.1, 0.09, 0.3, 0.05);

  const light = new THREE.PointLight(0xff8a32, 6.4, 8.2, 2);
  light.position.set(0, 0.52, 0);
  light.castShadow = false;
  light.userData.fireLight = true;
  group.add(light);
  const fill = new THREE.PointLight(0xffc078, 1.8, 4.4, 2);
  fill.position.set(0, 0.22, 0);
  fill.userData.fireLight = true;
  group.add(fill);

  addContactShadow(group, FIREPIT_RADIUS_M + 0.22);
  addGroundMarker(group, FIREPIT_RADIUS_M);
  return group;
}

function plant(): THREE.Group {
  const group = new THREE.Group();
  const bark = standardMap(barkTexture(), 0x5a3a22, { roughness: 0.92 });
  if (!bark.map) bark.color.set(0x6b4428);
  addMesh(group, new THREE.CylinderGeometry(0.045, 0.085, 1.28, 10), bark, [0, 0.64, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.07, 0.1, 0.12, 8), bark, [0, 0.06, 0]);
  const branches: Array<readonly [number, number, number, number, number, number, number]> = [
    [0.22, 1.22, 0.04, 0.12, 0, -0.82, 0.7],
    [-0.2, 1.18, -0.08, 0.16, 0.45, 0.88, 0.64],
    [0.05, 1.38, 0.22, -0.78, 0.12, 0.1, 0.58],
    [-0.06, 1.42, -0.2, 0.72, -0.2, -0.08, 0.52],
    [0.16, 1.52, -0.12, 0.2, 0.6, -0.7, 0.46],
    [-0.14, 1.58, 0.14, -0.15, -0.5, 0.75, 0.44],
  ];
  for (const [x, y, z, rx, ry, rz, len] of branches) {
    addMesh(group, new THREE.CylinderGeometry(0.012, 0.026, len, 7), bark, [x, y, z], [rx, ry, rz]);
  }

  const leafMaps = [leafCardTexture(1.2), leafCardTexture(2.8), leafCardTexture(4.1), leafCardTexture(5.6)];
  const greens = [0xd8f0b0, 0xc4e89a, 0xe8f6c4, 0xb6dc88, 0xf2f8d0, 0xcce8a4];
  const leafMats = greens.map((color, index) => {
    const map = leafMaps[index % leafMaps.length] ?? leafTexture();
    return new THREE.MeshLambertMaterial({
      map: map ?? undefined,
      color: map ? color : 0x4c9338,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.18,
      depthWrite: true,
    });
  });

  for (let i = 0; i < 140; i += 1) {
    const angle = hash(i + 1) * Math.PI * 2;
    const reach = 0.08 + hash(i + 4) * 0.7;
    const y = 1.22 + hash(i + 7) * 1.05;
    const leaf = addMesh(
      group,
      new THREE.PlaneGeometry(0.28 + hash(i) * 0.2, 0.34 + hash(i + 2) * 0.18),
      leafMats[i % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * reach, y, Math.sin(angle) * reach],
      [0.25 + hash(i) * 1.2, angle + hash(i + 3), 0.15 + hash(i + 5) * 0.9],
    );
    leaf.castShadow = true;
  }
  for (let i = 0; i < 28; i += 1) {
    const angle = (i / 28) * Math.PI * 2;
    addMesh(
      group,
      new THREE.PlaneGeometry(0.24, 0.3),
      leafMats[(i + 2) % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * 0.22, 1.16 + hash(i) * 0.22, Math.sin(angle) * 0.22],
      [0.7, angle, 0.25],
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
    child.scale.set(1, 1, 1);
    child.position.set(postX, baseHeight / 2, postZ);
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
    }
    if (child.userData.ember === true && child instanceof THREE.Mesh) {
      const material = child.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissiveIntensity = 2.1 + Math.sin(t * 9 + child.id) * 0.7;
      }
    }
    if (child instanceof THREE.PointLight && child.userData.fireLight === true) {
      child.intensity = (child.distance > 6 ? 5.6 : 1.6) + Math.sin(t * 13) * 0.55 + Math.sin(t * 23) * 0.22;
    }
  });
}

export function disposeDesignObject(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh) && !(child instanceof THREE.Line)) return;
    child.geometry.dispose();
    const material = child.material;
    const materials = Array.isArray(material) ? material : [material];
    for (const item of materials) {
      const mapped = item as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      if (mapped.map) mapped.map.dispose();
      item.dispose();
    }
  });
}

export type { DesignKind };
