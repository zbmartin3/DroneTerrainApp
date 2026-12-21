import * as THREE from "three";

import type { GroundSeat } from "../../shared/design-ground.ts";
import {
  FIREPIT_RADIUS_M,
  PLANT_CANOPY_RADIUS_M,
  ROOF_DEPTH_M,
  ROOF_HEIGHT_M,
  ROOF_WIDTH_M,
  type DesignKind,
  type DesignObject,
} from "../../shared/design-overlay.ts";
import {
  ashTexture,
  barkTexture,
  contactShadowTexture,
  leafTexture,
  metalTexture,
  shingleTexture,
  standardMap,
  stoneTexture,
  woodTexture,
} from "./design-materials.ts";

export const DESIGN_OBJECT_NAME = "design-object";
export const DESIGN_MARKER_NAME = "design-ground-marker";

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

function stoneGeometry(seed: number, radius: number): THREE.BufferGeometry {
  const geometry = new THREE.DodecahedronGeometry(radius, 0);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const jitter = 0.78 + hash(seed + i) * 0.4;
    position.setXYZ(i, position.getX(i) * jitter, position.getY(i) * (0.7 + hash(seed + i + 9) * 0.35), position.getZ(i) * jitter);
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
  const radius = Math.max(footprintRadius * 1.6, 3.4);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius + 0.28, 48),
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
    new THREE.CylinderGeometry(0.08, 0.11, 9.2, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd15a }),
  );
  pin.position.y = 4.6;
  pin.name = DESIGN_MARKER_NAME;
  pin.castShadow = false;
  group.add(pin);

  const head = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.46, 0),
    new THREE.MeshBasicMaterial({ color: 0xfff1b0 }),
  );
  head.position.y = 9.5;
  head.name = DESIGN_MARKER_NAME;
  group.add(head);
}

export function setDesignMarkersVisible(root: THREE.Object3D, visible: boolean): void {
  root.traverse((child) => {
    if (child.name === DESIGN_MARKER_NAME) child.visible = visible;
  });
}

function firepit(): THREE.Group {
  const group = new THREE.Group();
  const stoneMaps = [stoneTexture(1.1), stoneTexture(2.4), stoneTexture(3.8)];
  const stones = stoneMaps.map((map, index) => {
    const material = standardMap(map, index === 1 ? 0x8d8680 : 0x6f6a64, { roughness: 0.94, metalness: 0.02 });
    material.color.set(index === 1 ? 0x9a948c : 0x7a756e);
    return material;
  });
  const ringRadius = FIREPIT_RADIUS_M - 0.08;
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2;
    const radius = 0.095 + hash(i + 3) * 0.03;
    addMesh(
      group,
      stoneGeometry(i + 1, radius),
      stones[i % stones.length] ?? stones[0]!,
      [Math.cos(angle) * ringRadius, 0.09 + hash(i) * 0.03, Math.sin(angle) * ringRadius],
      [hash(i) * 0.6, angle, hash(i + 4) * 0.5],
    );
  }
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2 + 0.18;
    const radius = 0.08 + hash(i + 20) * 0.025;
    addMesh(
      group,
      stoneGeometry(i + 40, radius),
      stones[(i + 1) % stones.length] ?? stones[0]!,
      [Math.cos(angle) * (ringRadius - 0.02), 0.22, Math.sin(angle) * (ringRadius - 0.02)],
      [0.2, angle, 0.15],
    );
  }

  const metal = standardMap(metalTexture(), 0x1c1b1a, { roughness: 0.42, metalness: 0.78 });
  metal.color.set(0x2a2826);
  addMesh(group, new THREE.CylinderGeometry(0.4, 0.44, 0.18, 28, 1, true), metal, [0, 0.17, 0]);
  addMesh(group, new THREE.TorusGeometry(0.43, 0.025, 8, 28), metal, [0, 0.26, 0], [Math.PI / 2, 0, 0]);
  addMesh(group, new THREE.CircleGeometry(0.4, 28), standardMap(ashTexture(), 0x4a453f, { roughness: 1 }), [0, 0.1, 0], [-Math.PI / 2, 0, 0]);

  const bark = standardMap(barkTexture(), 0x5a3a22, { roughness: 0.88 });
  const logs: Array<readonly [number, number, number, number]> = [
    [0.18, 0.16, 0.04, 0.4],
    [-0.16, 0.15, -0.06, 1.3],
    [0.02, 0.17, 0.14, 2.1],
    [-0.04, 0.2, -0.12, 0.7],
  ];
  for (const [x, y, z, yaw] of logs) {
    addMesh(group, new THREE.CylinderGeometry(0.035, 0.042, 0.38, 8), bark, [x, y, z], [Math.PI / 2, yaw, 0.2]);
  }

  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xff9a32,
    emissive: 0xff5a10,
    emissiveIntensity: 2.1,
    roughness: 0.28,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
  });
  const flame = addMesh(group, new THREE.ConeGeometry(0.13, 0.52, 10), flameMat, [0, 0.52, 0]);
  flame.castShadow = false;
  flame.userData.flame = true;
  const flameInner = addMesh(
    group,
    new THREE.ConeGeometry(0.07, 0.34, 8),
    new THREE.MeshStandardMaterial({
      color: 0xfff4c2,
      emissive: 0xffd36a,
      emissiveIntensity: 2.4,
      transparent: true,
      opacity: 0.95,
      roughness: 0.22,
    }),
    [0.02, 0.48, -0.01],
  );
  flameInner.castShadow = false;
  flameInner.userData.flame = true;
  const flameSide = addMesh(
    group,
    new THREE.ConeGeometry(0.08, 0.36, 8),
    flameMat.clone(),
    [-0.05, 0.46, 0.04],
    [0.18, 0.4, -0.12],
  );
  flameSide.castShadow = false;
  flameSide.userData.flame = true;

  const light = new THREE.PointLight(0xff8a32, 4.2, 6.4, 2);
  light.position.set(0, 0.48, 0);
  light.castShadow = false;
  light.userData.fireLight = true;
  group.add(light);

  addContactShadow(group, FIREPIT_RADIUS_M + 0.18);
  addGroundMarker(group, FIREPIT_RADIUS_M);
  return group;
}

function plant(): THREE.Group {
  const group = new THREE.Group();
  const bark = standardMap(barkTexture(), 0x5a3a22, { roughness: 0.92 });
  bark.color.set(0x6b4428);
  const leaves = standardMap(leafTexture(), 0x2f7a32, { roughness: 0.68 });
  leaves.color.set(0x3f9a3c);
  addMesh(group, new THREE.CylinderGeometry(0.05, 0.08, 1.2, 9), bark, [0, 0.6, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.03, 0.045, 0.62, 7), bark, [0.2, 1.18, 0.05], [0.1, 0, -0.85]);
  addMesh(group, new THREE.CylinderGeometry(0.028, 0.04, 0.55, 7), bark, [-0.18, 1.16, -0.08], [0.15, 0.5, 0.9]);
  addMesh(group, new THREE.CylinderGeometry(0.024, 0.034, 0.48, 7), bark, [0.04, 1.32, 0.2], [-0.75, 0.15, 0.12]);

  const canopy: Array<readonly [number, number, number, number, number, number]> = [
    [0.02, 1.78, 0.02, 0.62, 0.42, 0.58],
    [0.42, 1.58, 0.14, 0.4, 0.28, 0.36],
    [-0.4, 1.56, -0.12, 0.38, 0.27, 0.35],
    [0.1, 1.62, -0.4, 0.34, 0.24, 0.32],
    [-0.08, 1.98, 0.2, 0.36, 0.26, 0.34],
    [0.26, 1.86, -0.2, 0.3, 0.22, 0.28],
    [-0.22, 1.84, 0.22, 0.28, 0.2, 0.26],
  ];
  for (const [x, y, z, sx, sy, sz] of canopy) {
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    const mesh = addMesh(group, geometry, leaves, [x, y, z], [hash(x + 2) * 0.8, hash(z + 3), hash(x) * 0.4], [sx, sy, sz]);
    mesh.castShadow = true;
  }
  const leafCard = leaves.clone();
  leafCard.side = THREE.DoubleSide;
  for (let i = 0; i < 18; i += 1) {
    const angle = (i / 18) * Math.PI * 2;
    const reach = 0.28 + hash(i + 8) * 0.38;
    const leaf = addMesh(
      group,
      new THREE.PlaneGeometry(0.22 + hash(i) * 0.1, 0.12 + hash(i + 2) * 0.06),
      leafCard,
      [Math.cos(angle) * reach, 1.55 + hash(i + 4) * 0.5, Math.sin(angle) * reach],
      [0.4 + hash(i) * 0.8, angle, 0.3],
    );
    leaf.castShadow = true;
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
    addMesh(group, new THREE.BoxGeometry(0.12, ROOF_HEIGHT_M - 0.35, 0.12), wood, [x, (ROOF_HEIGHT_M - 0.35) / 2, z]);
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
      const pulse = 0.92 + Math.sin(t * 11 + child.id) * 0.08 + Math.sin(t * 19) * 0.04;
      child.scale.set(1, pulse, 1);
    }
    if (child instanceof THREE.PointLight && child.userData.fireLight === true) {
      child.intensity = 2.45 + Math.sin(t * 13) * 0.35 + Math.sin(t * 23) * 0.18;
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

export function designKindLabel(kind: DesignKind): string {
  if (kind === "firepit") return "Firepit";
  if (kind === "plant") return "Plant";
  return "Roof";
}
