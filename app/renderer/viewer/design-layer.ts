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

function addGroundMarker(group: THREE.Group, radius: number): void {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 1.12, radius * 1.38, 40),
    new THREE.MeshBasicMaterial({
      color: 0xf0c14a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.name = DESIGN_MARKER_NAME;
  ring.castShadow = false;
  group.add(ring);

  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 2.4, 8),
    new THREE.MeshBasicMaterial({ color: 0xf0c14a }),
  );
  pin.position.y = 1.2;
  pin.name = DESIGN_MARKER_NAME;
  pin.castShadow = false;
  group.add(pin);

  const head = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.11, 0),
    new THREE.MeshBasicMaterial({ color: 0xffe08a }),
  );
  head.position.y = 2.48;
  head.name = DESIGN_MARKER_NAME;
  group.add(head);
}

function firepit(): THREE.Group {
  const group = new THREE.Group();
  const stoneMaps = [stoneTexture(1.1), stoneTexture(2.4), stoneTexture(3.8)];
  const stones = stoneMaps.map((map, index) =>
    standardMap(map, index === 1 ? 0x8d8172 : 0x7a7064, { roughness: 0.92, metalness: 0.02 }),
  );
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

  const metal = standardMap(metalTexture(), 0x2c2a28, { roughness: 0.38, metalness: 0.72 });
  addMesh(group, new THREE.CylinderGeometry(0.42, 0.46, 0.16, 24, 1, true), metal, [0, 0.16, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.46, 0.46, 0.03, 24), metal, [0, 0.25, 0]);
  addMesh(group, new THREE.CircleGeometry(0.42, 24), standardMap(ashTexture(), 0x3a3530, { roughness: 1 }), [0, 0.09, 0], [-Math.PI / 2, 0, 0]);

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
    color: 0xffb14a,
    emissive: 0xff6a18,
    emissiveIntensity: 1.35,
    roughness: 0.35,
    metalness: 0,
    transparent: true,
    opacity: 0.88,
  });
  const flame = addMesh(group, new THREE.ConeGeometry(0.11, 0.42, 10), flameMat, [0, 0.46, 0]);
  flame.castShadow = false;
  flame.userData.flame = true;
  const flameInner = addMesh(
    group,
    new THREE.ConeGeometry(0.06, 0.28, 8),
    new THREE.MeshStandardMaterial({
      color: 0xfff1b0,
      emissive: 0xffc14a,
      emissiveIntensity: 1.6,
      transparent: true,
      opacity: 0.9,
      roughness: 0.3,
    }),
    [0.02, 0.42, -0.01],
  );
  flameInner.castShadow = false;
  flameInner.userData.flame = true;

  const light = new THREE.PointLight(0xff8a32, 2.8, 5.2, 2);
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
  const bark = standardMap(barkTexture(), 0x6a4528, { roughness: 0.9 });
  const leaves = standardMap(leafTexture(), 0x3d8a38, { roughness: 0.7 });
  addMesh(group, new THREE.CylinderGeometry(0.045, 0.07, 1.15, 8), bark, [0, 0.58, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.028, 0.04, 0.55, 7), bark, [0.16, 1.15, 0.04], [0, 0, -0.7]);
  addMesh(group, new THREE.CylinderGeometry(0.026, 0.038, 0.5, 7), bark, [-0.14, 1.12, -0.06], [0.2, 0.4, 0.75]);
  addMesh(group, new THREE.CylinderGeometry(0.022, 0.032, 0.42, 7), bark, [0.02, 1.28, 0.16], [-0.6, 0.2, 0.1]);

  const canopy: Array<readonly [number, number, number, number, number, number]> = [
    [0, 1.72, 0, 0.72, 0.55, 0.68],
    [0.38, 1.52, 0.12, 0.48, 0.38, 0.44],
    [-0.34, 1.5, -0.1, 0.46, 0.36, 0.42],
    [0.08, 1.58, -0.36, 0.4, 0.32, 0.38],
    [-0.06, 1.92, 0.18, 0.42, 0.34, 0.4],
    [0.22, 1.78, -0.18, 0.34, 0.28, 0.32],
  ];
  for (const [x, y, z, sx, sy, sz] of canopy) {
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    const mesh = addMesh(group, geometry, leaves, [x, y, z], [hash(x + 2), hash(z + 3), 0], [sx, sy, sz]);
    mesh.castShadow = true;
  }

  addContactShadow(group, PLANT_CANOPY_RADIUS_M * 0.7);
  addGroundMarker(group, 0.55);
  return group;
}

function roof(): THREE.Group {
  const group = new THREE.Group();
  const wood = standardMap(woodTexture(), 0xb08958, { roughness: 0.72 });
  const shingles = standardMap(shingleTexture(), 0x8a4332, { roughness: 0.8 });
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
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const material = child.material;
    if (Array.isArray(material) || !(material instanceof THREE.MeshStandardMaterial)) return;
    if (material.userData.baseEmissive === undefined) {
      material.userData.baseEmissive = material.emissive.getHex();
      material.userData.baseEmissiveIntensity = material.emissiveIntensity;
    }
    if (selected) {
      material.emissive.set(0xc47a2c);
      material.emissiveIntensity = Math.max(0.35, material.userData.baseEmissiveIntensity as number);
    } else {
      material.emissive.setHex(material.userData.baseEmissive as number);
      material.emissiveIntensity = material.userData.baseEmissiveIntensity as number;
    }
    material.needsUpdate = true;
  });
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
