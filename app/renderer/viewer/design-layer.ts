import * as THREE from "three";

import type { GroundSeat } from "../../shared/design-ground.ts";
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
  addMesh(group, new THREE.CylinderGeometry(2.1, 2.3, 0.7, 18), standard(0x8a6d55), [0, 0.35, 0]);
  addMesh(group, new THREE.CylinderGeometry(1.35, 1.35, 0.28, 16), standard(0x2a211c), [0, 0.78, 0]);
  addMesh(
    group,
    new THREE.ConeGeometry(0.7, 1.6, 8),
    standard(0xff7a32, { emissive: 0xc43a08, emissiveIntensity: 0.7, roughness: 0.4 }),
    [0, 1.7, 0],
  );
  return group;
}

function plant(): THREE.Group {
  const group = new THREE.Group();
  addMesh(group, new THREE.CylinderGeometry(0.22, 0.32, 1.8, 8), standard(0x6a4528), [0, 0.9, 0]);
  addMesh(group, new THREE.SphereGeometry(1.5, 12, 10), standard(0x3f9a3a), [0, 2.5, 0]);
  addMesh(group, new THREE.SphereGeometry(1.05, 10, 8), standard(0x54b048), [0.8, 2.15, 0.25]);
  addMesh(group, new THREE.SphereGeometry(0.9, 10, 8), standard(0x2f7a32), [-0.7, 2.05, -0.3]);
  return group;
}

function roof(): THREE.Group {
  const group = new THREE.Group();
  const post = standard(0xc4a06a);
  const cover = standard(0xb85a3a);
  const posts: Array<readonly [number, number]> = [
    [-3.6, -2.5],
    [3.6, -2.5],
    [-3.6, 2.5],
    [3.6, 2.5],
  ];
  for (const [x, z] of posts) {
    addMesh(group, new THREE.CylinderGeometry(0.18, 0.2, 4.4, 8), post, [x, 2.2, z]);
  }
  addMesh(group, new THREE.BoxGeometry(8.2, 0.28, 5.8), cover, [0, 4.5, 0]);
  addMesh(group, new THREE.BoxGeometry(8.6, 0.16, 0.35), cover, [0, 4.72, 2.8]);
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
