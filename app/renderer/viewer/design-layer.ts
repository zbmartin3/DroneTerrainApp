import * as THREE from "three";

import type { DesignKind, DesignObject } from "../../shared/design-overlay.ts";

export const DESIGN_OBJECT_NAME = "design-object";

function standard(color: number, extras: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.72,
    metalness: 0.04,
    ...extras,
  });
}

function addMesh(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: readonly [number, number, number],
  rotation: readonly [number, number, number] = [0, 0, 0],
): void {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  group.add(mesh);
}

function firepit(): THREE.Group {
  const group = new THREE.Group();
  addMesh(group, new THREE.CylinderGeometry(0.72, 0.78, 0.28, 18), standard(0x6b5a4a), [0, 0.14, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.48, 0.48, 0.12, 16), standard(0x2a211c), [0, 0.3, 0]);
  addMesh(
    group,
    new THREE.ConeGeometry(0.22, 0.55, 8),
    standard(0xe07030, { emissive: 0x8a2a08, emissiveIntensity: 0.55, roughness: 0.4 }),
    [0, 0.62, 0],
  );
  return group;
}

function plant(): THREE.Group {
  const group = new THREE.Group();
  addMesh(group, new THREE.CylinderGeometry(0.08, 0.12, 0.7, 8), standard(0x5a3b24), [0, 0.35, 0]);
  addMesh(group, new THREE.SphereGeometry(0.55, 12, 10), standard(0x3f7a3a), [0, 0.95, 0]);
  addMesh(group, new THREE.SphereGeometry(0.38, 10, 8), standard(0x4f8f42), [0.28, 0.82, 0.1]);
  addMesh(group, new THREE.SphereGeometry(0.32, 10, 8), standard(0x356b32), [-0.24, 0.78, -0.12]);
  return group;
}

function roof(): THREE.Group {
  const group = new THREE.Group();
  const post = standard(0x8a6a45);
  const cover = standard(0x6d4c3a);
  const posts: Array<readonly [number, number]> = [
    [-1.5, -1.05],
    [1.5, -1.05],
    [-1.5, 1.05],
    [1.5, 1.05],
  ];
  for (const [x, z] of posts) {
    addMesh(group, new THREE.CylinderGeometry(0.08, 0.09, 2.2, 8), post, [x, 1.1, z]);
  }
  addMesh(group, new THREE.BoxGeometry(3.5, 0.12, 2.5), cover, [0, 2.26, 0]);
  addMesh(group, new THREE.BoxGeometry(3.7, 0.08, 0.18), cover, [0, 2.36, 1.2]);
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

export function applyDesignTransform(group: THREE.Object3D, record: DesignObject): void {
  group.position.set(record.x, record.y, record.z);
  group.rotation.set(0, record.rotation_y, 0);
  group.scale.setScalar(record.scale);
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
      material.emissiveIntensity = 0.45;
    } else {
      material.emissive.setHex(material.userData.baseEmissive as number);
      material.emissiveIntensity = material.userData.baseEmissiveIntensity as number;
    }
    material.needsUpdate = true;
  });
}

export function disposeDesignObject(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh) && !(child instanceof THREE.Line)) return;
    child.geometry.dispose();
    const material = child.material;
    if (Array.isArray(material)) {
      for (const item of material) item.dispose();
    } else {
      material.dispose();
    }
  });
}

export function designKindLabel(kind: DesignKind): string {
  if (kind === "firepit") return "Firepit";
  if (kind === "plant") return "Plant";
  return "Roof";
}
