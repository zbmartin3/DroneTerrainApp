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
  const colors = new Float32Array(position.count * 3);
    const squashX = 0.68 + hash(seed) * 0.62;
  const squashY = 0.52 + hash(seed + 1) * 0.46;
  const squashZ = 0.66 + hash(seed + 2) * 0.64;
  const planes: Array<{ nx: number; ny: number; nz: number; dist: number }> = [];
  const planeCount = 3 + Math.floor(hash(seed + 9) * 3);
  for (let p = 0; p < planeCount; p += 1) {
    const nx = hash(seed + 10 + p * 3) * 2 - 1;
    const ny = hash(seed + 11 + p * 3) * 2 - 1;
    const nz = hash(seed + 12 + p * 3) * 2 - 1;
    const len = Math.hypot(nx, ny, nz) || 1;
    planes.push({
      nx: nx / len,
      ny: ny / len,
      nz: nz / len,
      dist: radius * (0.5 + hash(seed + 40 + p) * 0.28),
    });
  }
  for (let i = 0; i < position.count; i += 1) {
    let x = position.getX(i) * squashX;
    let y = position.getY(i) * squashY;
    let z = position.getZ(i) * squashZ;
    const n1 = noise3(x * 5.4, y * 5.4, z * 5.4, seed);
    const n2 = noise3(x * 12.2, y * 12.2, z * 12.2, seed + 3);
    const lump = 0.92 + n1 * 0.1 + n2 * 0.05;
    x *= lump;
    y *= lump;
    z *= lump;
    for (const plane of planes) {
      const d = x * plane.nx + y * plane.ny + z * plane.nz;
      if (d > plane.dist) {
        const pull = d - plane.dist;
        x -= plane.nx * pull;
        y -= plane.ny * pull;
        z -= plane.nz * pull;
      }
    }
    if (hash(seed + i * 0.19) > 0.88) {
      const chip = 0.84 + hash(seed + i) * 0.1;
      x *= chip;
      y *= chip;
      z *= chip;
    }
    if (y < 0) y *= 0.7;
    position.setXYZ(i, x, y, z);
    const mineral = 0.9 + n1 * 0.16 + (hash(seed + i * 0.31) - 0.5) * 0.1;
    const underside = y < 0 ? 0.58 + 0.34 * Math.min(1, (y / radius + 1) * 0.7) : mineral;
    const chipShade = hash(seed + i * 0.19) > 0.88 ? 0.88 : 1;
    colors[i * 3] = underside * chipShade * (0.94 + hash(seed + 8) * 0.1);
    colors[i * 3 + 1] = underside * chipShade * 0.96;
    colors[i * 3 + 2] = underside * chipShade * (0.88 + hash(seed + 11) * 0.1);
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
  const geometry = new THREE.CylinderGeometry(radiusA, radiusB, length, 28, 22, false);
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
    const knotAt = 0.18 + hash(seed + 5) * 0.58;
    const knotSpan = (along - knotAt) * 6.2;
    const knot = Math.exp(-(knotSpan * knotSpan)) * (0.08 + hash(seed + 6) * 0.14);
    const knot2At = 0.35 + hash(seed + 8) * 0.4;
    const knot2Span = (along - knot2At) * 7.4;
    const knot2 = Math.exp(-(knot2Span * knot2Span)) * (0.04 + hash(seed + 9) * 0.08);
    if (radial < 1e-5) {
      position.setXYZ(i, ox, y, oz);
    } else {
      const angle = Math.atan2(z, x);
      const oval = 1 + Math.sin(angle * 2 + seed) * 0.11 + Math.cos(angle * 3 - seed) * 0.07;
      const barkRidge =
        Math.sin(angle * (5 + hash(seed + 10) * 4) + along * 9) * 0.1 +
        Math.sin(angle * 9 - along * 14 + seed) * 0.06;
      const grain = (hash(seed + Math.round(along * 11) * 2.4 + Math.round(angle * 2.1)) - 0.5) * 0.16;
      const swell = 1 + Math.sin(along * Math.PI) * (0.06 + hash(seed + 4) * 0.12) + knot + knot2 + grain + barkRidge;
      position.setX(i, Math.cos(angle) * radial * oval * swell + ox);
      position.setZ(i, Math.sin(angle) * radial * oval * swell + oz);
    }
    // Char is strongest at the burning end (local -Y) and fades along the log.
    const char = Math.max(0, 1 - along / 0.42);
    const crack = hash(seed + Math.round(along * 8) + i * 0.07) > 0.82 ? 0.18 : 0;
    const shade = 1 - char * 0.78 - crack;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade * (1 - char * 0.16);
    colors[i * 3 + 2] = shade * (1 - char * 0.22);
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
    const jag = 0.48 + hash(seed + i * 1.9) * 0.72;
    const chip = (hash(seed + i * 3.1) - 0.28) * radius * 0.95;
    const split = hash(seed + i * 4.7) > 0.78 ? 0.72 : 1;
    position.setXYZ(i, x * jag * split, y * jag * split, chip);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function leafVolumeGeometry(width: number, height: number, seed: number): THREE.BufferGeometry {
  const rows = 16;
  const cols = 9;
  const thickness = 0.016 + hash(seed) * 0.008;
  const bend = 0.028 + hash(seed + 2) * 0.03;
  const twist = (hash(seed + 4) - 0.5) * 0.2;
  const asym = 0.78 + hash(seed + 6) * 0.4;
  const lance = hash(seed + 7);
  const lobe = hash(seed + 11);
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfWidth = (t: number, side: number): number => {
    const oval = Math.pow(Math.sin(Math.PI * Math.max(0.03, Math.min(0.99, t))), 0.42);
    const spear = Math.sin(Math.PI * Math.pow(t, 0.62)) * (0.92 - t * 0.18);
    const heart = oval * (0.78 + 0.28 * Math.sin(t * Math.PI));
    let profile = lance > 0.7 ? spear : lance > 0.32 ? oval * (0.94 + 0.08 * (1 - t)) : heart;
    if (lobe > 0.55) {
      profile *= 1 + Math.sin(t * Math.PI * 2.2 + seed) * 0.12;
    }
    const row = Math.round(t * rows);
    const serration =
      1 +
      Math.sin(t * (11 + hash(seed + 5) * 9) + seed + side) * 0.2 +
      (hash(seed + row * 3 + side * 2) - 0.5) * 0.28;
    const sideScale = side < 0 ? asym : 2 - asym;
    return width * 0.5 * Math.max(0.025, profile) * serration * sideScale;
  };
  const curlAt = (x: number, t: number): number =>
    Math.sin(t * Math.PI) * bend + Math.abs(x) * 0.08 + x * twist * 0.12;
  const addGrid = (face: number): number => {
    const start = positions.length / 3;
    for (let r = 0; r <= rows; r += 1) {
      const t = r / rows;
      const y = -height * 0.5 + t * height;
      const left = halfWidth(t, -1);
      const right = halfWidth(t, 1);
      for (let c = 0; c <= cols; c += 1) {
        const u = c / cols;
        const x = -left + (left + right) * u;
        const ribU = (u - 0.5) * 7.2;
        const rib = Math.exp(-(ribU * ribU)) * Math.min(width, height) * 0.055;
        const lateral = Math.abs(Math.sin(t * 11 + seed)) * Math.abs(u - 0.5) * 0.012;
        positions.push(x, y, curlAt(x, t) + rib - lateral + face * thickness * 0.5);
        uvs.push(u, t);
        const yellow = hash(seed + 8);
        const edge = Math.abs(u - 0.5) * 2;
        const shadeU = (u - 0.5) * 8;
        const ribShade = 1 - Math.exp(-(shadeU * shadeU)) * 0.22;
        const veinLine = Math.abs(Math.sin(t * 9.5 + seed)) > 0.86 && edge < 0.92 ? 0.82 : 1;
        colors.push(
          (0.52 + yellow * 0.38 + edge * 0.1 + (1 - t) * 0.05) * ribShade * veinLine,
          (0.78 + (1 - yellow) * 0.14 + hash(seed + 9) * 0.12) * ribShade * veinLine,
          (0.16 + hash(seed + 10) * 0.1) * ribShade * veinLine,
        );
      }
    }
    const stride = cols + 1;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const a = start + r * stride + c;
        if (face > 0) indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
        else indices.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
      }
    }
    return start;
  };
  const front = addGrid(1);
  const back = addGrid(-1);
  const stride = cols + 1;
  for (let r = 0; r < rows; r += 1) {
    const fL0 = front + r * stride;
    const fL1 = front + (r + 1) * stride;
    const bL0 = back + r * stride;
    const bL1 = back + (r + 1) * stride;
    indices.push(fL0, bL0, fL1, fL1, bL0, bL1);
    const fR0 = front + r * stride + cols;
    const fR1 = front + (r + 1) * stride + cols;
    const bR0 = back + r * stride + cols;
    const bR1 = back + (r + 1) * stride + cols;
    indices.push(fR0, fR1, bR0, fR1, bR1, bR0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function flameVolumeGeometry(width: number, height: number, seed: number): THREE.BufferGeometry {
  const radial = 18;
  const rings = 22;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const splitAt = 0.38 + hash(seed) * 0.22;
  for (let r = 0; r <= rings; r += 1) {
    const t = r / rings;
    const y = t * height;
    const belly = Math.sin(Math.min(1, t * 1.12) * Math.PI);
    const profile = belly * (1 - t * 0.22) * (0.72 + 0.28 * Math.sin(t * 6.4 + seed));
    const radius = width * 0.5 * Math.max(0.04, profile);
    const leanX =
      Math.sin(t * 2.8 + seed) * width * 0.42 * t +
      Math.sin(t * 8.4 + seed) * width * 0.12 +
      Math.sin(t * 13.1 + seed * 1.7) * width * 0.05;
    const leanZ = Math.cos(t * 2.1 + seed * 1.3) * width * 0.34 * t + Math.sin(t * 9.6 + seed) * width * 0.08;
    for (let i = 0; i < radial; i += 1) {
      const angle = (i / radial) * Math.PI * 2;
      const tongue = Math.max(0, Math.sin(angle * 3 + seed + t * 4.5));
      const pinch = t > splitAt ? 1 - (t - splitAt) * (0.38 + hash(seed + i) * 0.22) * (1 - tongue * 0.55) : 1;
      const wobble =
        1 +
        Math.sin(angle * 2 + seed + t * 6) * 0.22 +
        Math.sin(angle * 5 - t * 11 + seed) * 0.14 +
        Math.sin(angle * 8 + t * 15 + seed) * 0.08 +
        (hash(seed + i * 1.7 + r * 0.4) - 0.5) * 0.1;
      positions.push(
        leanX + Math.cos(angle) * radius * wobble * pinch,
        y + Math.sin(angle * 4 + t * 9 + seed) * height * 0.03 * t,
        leanZ + Math.sin(angle) * radius * wobble * pinch,
      );
      uvs.push(i / radial, t);
      const core = Math.max(0, 1 - t * 1.28);
      const tip = Math.max(0, t - 0.38) / 0.62;
      const lick = 0.08 * Math.sin(angle * 3 + t * 8 + seed);
      colors.push(1, 0.2 + core * 0.66 - tip * 0.18 + lick, 0.02 + core * 0.2);
    }
  }
  for (let r = 0; r < rings; r += 1) {
    for (let i = 0; i < radial; i += 1) {
      const a = r * radial + i;
      const b = r * radial + ((i + 1) % radial);
      const c = (r + 1) * radial + i;
      const d = (r + 1) * radial + ((i + 1) % radial);
      indices.push(a, c, b, b, c, d);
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

function bowlWallGeometry(radiusTop: number, radiusBottom: number, height: number, seed: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 40, 8, true);
  const position = geometry.getAttribute("position");
  const half = height / 2;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const radial = Math.hypot(x, z);
    if (radial < 1e-5) continue;
    const angle = Math.atan2(z, x);
    const along = (y + half) / height;
    const dent = 1 + Math.sin(angle * 5 + seed) * 0.018 + Math.sin(angle * 9 - seed) * 0.01;
    const sootWarp = (hash(seed + Math.round(angle * 6) + Math.round(along * 5)) - 0.5) * 0.012;
    position.setX(i, Math.cos(angle) * radial * dent + Math.cos(angle) * sootWarp);
    position.setZ(i, Math.sin(angle) * radial * dent + Math.sin(angle) * sootWarp);
    position.setY(i, y + Math.sin(angle * 4 + seed) * 0.006 * along);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function unevenRimGeometry(radius: number, tube: number, seed: number): THREE.BufferGeometry {
  const geometry = new THREE.TorusGeometry(radius, tube, 14, 48);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const angle = Math.atan2(y, x);
    const dent = 1 + Math.sin(angle * 6 + seed) * 0.07 + Math.sin(angle * 11 - seed) * 0.035;
    const lift = Math.sin(angle * 3 + seed) * 0.014 + (hash(seed + Math.round(angle * 8)) - 0.5) * 0.016;
    position.setXYZ(i, x * dent, y * dent, z + lift);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function ashBedGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geometry = new THREE.CircleGeometry(radius, 36);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const r = Math.hypot(x, y) / radius;
    const mound = (1 - r * r) * 0.018 + (hash(seed + i * 0.37) - 0.5) * 0.01;
    position.setZ(i, mound);
    const char = hash(seed + i * 0.21) > 0.72 ? 0.45 : 0.92 + hash(seed + i) * 0.08;
    colors[i * 3] = char;
    colors[i * 3 + 1] = char * 0.96;
    colors[i * 3 + 2] = char * 0.9;
  }
  position.needsUpdate = true;
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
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
  const tilt = 0.1 + hash(seed) * 0.28;
  const log = addMesh(group, logGeometry(seed, length, radiusA, radiusB, 0.07 + hash(seed) * 0.08), bark, [x, y, z], [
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

function flameMaterial(opacity: number, additive = false, seed = 1): THREE.ShaderMaterial {
  const map = fireTexture(seed);
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: opacity },
      uMap: { value: map },
      uHasMap: { value: map ? 1 : 0 },
    },
    vertexShader: `
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vAlong;
      varying vec2 vUv;
      void main() {
        vColor = color;
        vAlong = uv.y;
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform sampler2D uMap;
      uniform float uHasMap;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vAlong;
      varying vec2 vUv;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float body = pow(facing, 0.48);
        float tip = smoothstep(1.0, 0.36, vAlong);
        vec4 fire = uHasMap > 0.5 ? texture2D(uMap, vec2(vUv.x, 1.0 - vAlong)) : vec4(1.0);
        float breakup = mix(1.0, max(fire.a, 0.35), 0.42);
        float lick = 0.72 + 0.28 * sin(vUv.x * 22.0 + vAlong * 13.0);
        float alpha = uOpacity * mix(0.16, 1.0, body) * mix(0.32, 1.0, tip) * breakup * lick;
        if (alpha < 0.03) discard;
        vec3 tint = mix(vColor, fire.rgb, 0.22 * uHasMap);
        gl_FragColor = vec4(tint, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
    vertexColors: true,
    toneMapped: false,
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
  seed: number,
): THREE.Mesh {
  const tongue = addMesh(group, flameVolumeGeometry(width, height, seed), material, [x, y, z], [tilt, yaw, 0]);
  tongue.castShadow = false;
  tongue.receiveShadow = false;
  tongue.userData.flame = true;
  const shell = addMesh(
    group,
    flameVolumeGeometry(width * 1.28, height * 1.06, seed + 0.7),
    flameMaterial(0.28, true, seed + 0.7),
    [x, y, z],
    [tilt * 0.8, yaw + 0.4, 0],
  );
  shell.castShadow = false;
  shell.receiveShadow = false;
  shell.userData.flame = true;
  return tongue;
}

function firepit(): THREE.Group {
  const group = new THREE.Group();
  const stoneTints = [0xffffff, 0xf0e4d4, 0xe0d4c4, 0xc8c0b4, 0xead8b8, 0xc4d0b0, 0xd8c8b4, 0xe8dcc8];
  const stoneRoughness = [0.98, 0.94, 0.97, 0.92, 0.99, 0.95, 0.96, 0.93];
  const stoneMaps = Array.from({ length: 10 }, (_, i) => stoneTexture(1.1 + i * 1.37));
  const stoneRough = Array.from({ length: 6 }, (_, i) => stoneRoughnessTexture(1.1 + i * 1.21));
  const stones = stoneMaps.map((map, index) => {
    if (map) {
      map.offset.set(hash(index + 2.2), hash(index + 4.8));
      map.repeat.set(0.7 + hash(index + 6) * 0.7, 0.7 + hash(index + 8) * 0.65);
      map.needsUpdate = true;
    }
    const material = standardMap(map, 0x6e675c, {
      roughness: stoneRoughness[index % stoneRoughness.length] ?? 0.95,
      metalness: 0.012,
      roughnessMap: stoneRough[index % stoneRough.length] ?? undefined,
      vertexColors: true,
    });
    material.color.set(map ? (stoneTints[index % stoneTints.length] ?? 0xffffff) : 0x6e675c);
    return material;
  });
  const ringRadius = FIREPIT_RADIUS_M - 0.1;
  const stoneShadow = contactShadowTexture();
  const addStoneContact = (sx: number, sy: number, sz: number, radius: number): void => {
    const material = new THREE.MeshBasicMaterial({
      map: stoneShadow ?? undefined,
      color: stoneShadow ? 0xffffff : 0x000000,
      transparent: true,
      opacity: stoneShadow ? 0.92 : 0.28,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.22, 16), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(sx, Math.max(0.01, sy - radius * 0.42), sz);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  };
  const addGapShadow = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number): void => {
    const material = new THREE.MeshBasicMaterial({
      map: stoneShadow ?? undefined,
      color: stoneShadow ? 0x1a1410 : 0x000000,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.55, 12), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((ax + bx) * 0.5, Math.max(0.012, (ay + by) * 0.5 - radius * 0.18), (az + bz) * 0.5);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  };
  const outerCount = 18;
  const outerRadii = Array.from({ length: outerCount }, (_, i) => {
    const kind = hash(i + 3);
    if (kind > 0.78) return 0.132 + hash(i) * 0.048;
    if (kind > 0.42) return 0.09 + hash(i + 4) * 0.038;
    return 0.058 + hash(i + 5) * 0.03;
  });
  const outerSteps = outerRadii.map((radius, i) => {
    const next = outerRadii[(i + 1) % outerCount] ?? radius;
    return (radius + next) * 0.76;
  });
  const outerSpan = outerSteps.reduce((sum, step) => sum + step, 0);
  let outerAngle = hash(1) * 0.18;
  const outerCenters: Array<readonly [number, number, number, number]> = [];
  for (let i = 0; i < outerCount; i += 1) {
    const radius = outerRadii[i] ?? 0.09;
    const center = ringRadius + radius * 0.08;
    const sx = Math.cos(outerAngle) * center;
    const sy = radius * 0.54;
    const sz = Math.sin(outerAngle) * center;
    addMesh(
      group,
      fieldstoneGeometry(i + 1, radius),
      stones[i % stones.length] ?? stones[0]!,
      [sx, sy, sz],
      [hash(i) * 0.7, outerAngle, hash(i + 4) * 0.55],
    );
    addStoneContact(sx, sy, sz, radius);
    outerCenters.push([sx, sy, sz, radius]);
    outerAngle += ((outerSteps[i] ?? radius) / outerSpan) * Math.PI * 2;
  }
  for (let i = 0; i < outerCenters.length; i += 1) {
    const a = outerCenters[i]!;
    const b = outerCenters[(i + 1) % outerCenters.length]!;
    addGapShadow(a[0], a[1], a[2], b[0], b[1], b[2], (a[3] + b[3]) * 0.5);
  }
  const stackCount = 14;
  const stackRadii = Array.from({ length: stackCount }, (_, i) => 0.042 + hash(i + 20) * 0.07);
  const stackSteps = stackRadii.map((radius, i) => {
    const next = stackRadii[(i + 1) % stackCount] ?? radius;
    return (radius + next) * 0.72;
  });
  const stackSpan = stackSteps.reduce((sum, step) => sum + step, 0);
  let stackAngle = 0.14 + hash(11) * 0.1;
  const stackCenters: Array<readonly [number, number, number, number]> = [];
  for (let i = 0; i < stackCount; i += 1) {
    const radius = stackRadii[i] ?? 0.06;
    const center = ringRadius - 0.03;
    const sx = Math.cos(stackAngle) * center;
    const sy = 0.176 + hash(i) * 0.05;
    const sz = Math.sin(stackAngle) * center;
    addMesh(
      group,
      fieldstoneGeometry(i + 40, radius),
      stones[(i + 2) % stones.length] ?? stones[0]!,
      [sx, sy, sz],
      [0.18 + hash(i) * 0.32, stackAngle, 0.12 + hash(i + 2) * 0.3],
    );
    addStoneContact(sx, sy, sz, radius * 0.9);
    stackCenters.push([sx, sy, sz, radius]);
    stackAngle += ((stackSteps[i] ?? radius) / stackSpan) * Math.PI * 2;
  }
  for (let i = 0; i < stackCenters.length; i += 1) {
    const a = stackCenters[i]!;
    const b = stackCenters[(i + 1) % stackCenters.length]!;
    addGapShadow(a[0], a[1], a[2], b[0], b[1], b[2], (a[3] + b[3]) * 0.45);
  }
  for (let i = 0; i < 10; i += 1) {
    const angle = ((i + 0.5) / 10) * Math.PI * 2 + hash(i + 30) * 0.08;
    const radius = 0.034 + hash(i + 33) * 0.036;
    const sx = Math.cos(angle) * (ringRadius - 0.012);
    const sy = 0.09 + hash(i) * 0.03;
    const sz = Math.sin(angle) * (ringRadius - 0.012);
    addMesh(
      group,
      fieldstoneGeometry(i + 70, radius),
      stones[(i + 4) % stones.length] ?? stones[0]!,
      [sx, sy, sz],
      [0.24 + hash(i) * 0.28, angle, 0.16 + hash(i + 2) * 0.24],
    );
    addStoneContact(sx, sy, sz, radius * 0.85);
  }

  const metalMap = weatheredMetalTexture();
  const metalRough = metalRoughnessTexture();
  const metal = standardMap(metalMap, 0x2c2a28, {
    roughness: 0.78,
    metalness: 0.7,
    roughnessMap: metalRough ?? undefined,
  });
  if (!metal.map) metal.color.set(0x2c2a28);
  const inner = standardMap(bowlInteriorTexture(), 0x2a2420, {
    roughness: 0.92,
    metalness: 0.28,
    emissive: 0x4a1808,
    emissiveIntensity: 0.35,
    side: THREE.DoubleSide,
  });
  if (!inner.map) inner.color.set(0x2a2420);
  addMesh(group, bowlWallGeometry(0.4, 0.445, 0.21, 1.4), metal, [0, 0.16, 0]);
  addMesh(group, bowlWallGeometry(0.382, 0.398, 0.185, 2.6), inner, [0, 0.168, 0]);
  const rim = addMesh(group, unevenRimGeometry(0.428, 0.03, 3.1), metal, [0, 0.272, 0], [Math.PI / 2, 0, 0]);
  rim.castShadow = true;
  const ash = standardMap(ashTexture(), 0x7a736a, { roughness: 1, vertexColors: true });
  if (!ash.map) ash.color.set(0x8a8176);
  addMesh(group, ashBedGeometry(0.385, 1.8), ash, [0, 0.128, 0], [-Math.PI / 2, 0, 0]);
  addMesh(group, new THREE.CircleGeometry(0.4, 28), ash, [0, 0.07, 0], [-Math.PI / 2, 0, 0]);

  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xff6a22,
    emissive: 0xff4a10,
    emissiveIntensity: 3.1,
    roughness: 0.45,
  });
  const charcoal = standardMap(charredBarkTexture(), 0x1a1612, { roughness: 0.98 });
  for (let i = 0; i < 18; i += 1) {
    const angle = hash(i + 2) * Math.PI * 2;
    const reach = hash(i + 5) * 0.24;
    const ember = addMesh(
      group,
      new THREE.SphereGeometry(0.012 + hash(i) * 0.02, 7, 6),
      emberMat,
      [Math.cos(angle) * reach, 0.142 + hash(i) * 0.012, Math.sin(angle) * reach],
    );
    ember.castShadow = false;
    ember.userData.ember = true;
  }
  for (let i = 0; i < 8; i += 1) {
    const angle = hash(i + 11) * Math.PI * 2;
    const reach = 0.06 + hash(i + 13) * 0.2;
    addMesh(
      group,
      fieldstoneGeometry(i + 90, 0.018 + hash(i) * 0.016),
      charcoal,
      [Math.cos(angle) * reach, 0.138, Math.sin(angle) * reach],
      [hash(i) * 1.2, angle, hash(i + 2)],
    );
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
    emissive: 0x6a220c,
    emissiveIntensity: 0.55,
    vertexColors: true,
  });
  if (!char.map) char.color.set(0x1c1612);
  addLog(group, barks[0]!, ends[0]!, char, 0.15, 0.158, 0.04, 0.42, 0.52, 0.034, 0.078, 1.2);
  addLog(group, barks[1]!, ends[1]!, char, -0.14, 0.152, -0.05, 1.18, 0.43, 0.062, 0.046, 2.4);
  addLog(group, barks[2]!, ends[2]!, char, 0.02, 0.172, 0.12, 2.15, 0.38, 0.028, 0.058, 3.6);
  addLog(group, barks[3]!, ends[0]!, char, -0.03, 0.188, -0.11, 0.68, 0.47, 0.052, 0.036, 4.8);

  const flames = [
    flameMaterial(0.7, false, 1.1),
    flameMaterial(0.64, false, 2.4),
    flameMaterial(0.6, false, 3.8),
    flameMaterial(0.56, false, 5.2),
    flameMaterial(0.52, false, 6.6),
  ];
  addFlameTongue(group, flames[0]!, 0.1, 0.2, 0.05, 0.25, 0.15, 0.54, 0.22, 1.1);
  addFlameTongue(group, flames[1]!, -0.11, 0.2, 0.06, 1.2, 0.14, 0.4, -0.26, 2.4);
  addFlameTongue(group, flames[2]!, 0.04, 0.2, -0.1, 2.3, 0.14, 0.48, 0.24, 3.8);
  addFlameTongue(group, flames[3]!, -0.03, 0.2, -0.03, 0.75, 0.12, 0.3, 0.12, 5.2);
  addFlameTongue(group, flames[4]!, 0.12, 0.2, -0.05, 1.7, 0.1, 0.26, -0.18, 6.1);
  addFlameTongue(group, flames[1]!, -0.12, 0.2, 0.0, 2.7, 0.1, 0.24, 0.2, 7.4);
  addFlameTongue(group, flames[2]!, 0.03, 0.2, 0.11, 0.5, 0.09, 0.22, -0.14, 8.8);
  addFlameTongue(group, flames[3]!, -0.05, 0.2, -0.11, 1.9, 0.09, 0.2, 0.16, 9.6);
  const core = addFlameTongue(group, flameMaterial(0.74, false, 8.2), 0.0, 0.2, 0.0, 0.4, 0.12, 0.34, 0.04, 8.2);
  core.userData.flameCore = true;

  const emberFly = new THREE.MeshStandardMaterial({
    color: 0xffb040,
    emissive: 0xff6a18,
    emissiveIntensity: 3.2,
    roughness: 0.4,
  });
  for (let i = 0; i < 9; i += 1) {
    const spark = addMesh(
      group,
      new THREE.SphereGeometry(0.006 + hash(i + 8) * 0.007, 6, 5),
      emberFly,
      [(hash(i) - 0.5) * 0.12, 0.28 + hash(i + 2) * 0.22, (hash(i + 4) - 0.5) * 0.12],
    );
    spark.castShadow = false;
    spark.userData.emberFly = true;
    spark.userData.emberBaseY = spark.position.y;
  }

  const glowMap = glowTexture();
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap ?? undefined,
      color: glowMap ? 0xff8a32 : 0xff6a18,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  glow.scale.set(0.86, 0.56, 1);
  glow.position.set(0, 0.26, 0);
  glow.userData.fireGlow = true;
  group.add(glow);
  const bowlGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap ?? undefined,
      color: 0xff6a18,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  bowlGlow.scale.set(0.7, 0.32, 1);
  bowlGlow.position.set(0, 0.17, 0);
  bowlGlow.userData.fireGlow = true;
  group.add(bowlGlow);

  const light = new THREE.PointLight(0xff6a1a, 9.6, 8.8, 2);
  light.position.set(0, 0.4, 0);
  light.castShadow = false;
  light.userData.fireLight = true;
  group.add(light);
  const fill = new THREE.PointLight(0xff7a28, 4.6, 3.8, 2);
  fill.position.set(0, 0.2, 0);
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
    const tints = [0xffffff, 0xf4f8dc, 0xeef6d0, 0xfff6d8, 0xe8f4c4, 0xf8ffe8];
    return new THREE.MeshStandardMaterial({
      map: map ?? undefined,
      color: map ? (tints[index] ?? 0xffffff) : 0x6cbc48,
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.58,
      metalness: 0.0,
      emissive: 0x2c4818,
      emissiveIntensity: 0.28,
    });
  });

  for (let i = 0; i < 320; i += 1) {
    const angle = hash(i + 1) * Math.PI * 2;
    const reach = 0.04 + Math.pow(hash(i + 4), 0.78) * 0.82;
    const y = 1.1 + Math.pow(hash(i + 7), 0.88) * 1.22;
    const leaf = addMesh(
      group,
      leafVolumeGeometry(0.15 + hash(i) * 0.12, 0.18 + hash(i + 2) * 0.15, i + 0.4),
      leafMats[i % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * reach, y, Math.sin(angle) * reach],
      [0.04 + hash(i) * 0.7, angle + hash(i + 3) * 1.4, 0.04 + hash(i + 5) * 0.65],
    );
    leaf.castShadow = true;
  }
  for (let i = 0; i < 72; i += 1) {
    const angle = (i / 72) * Math.PI * 2 + hash(i) * 0.16;
    addMesh(
      group,
      leafVolumeGeometry(0.16 + hash(i) * 0.06, 0.19 + hash(i + 2) * 0.07, i + 20),
      leafMats[(i + 3) % leafMats.length] ?? leafMats[0]!,
      [Math.cos(angle) * (0.12 + hash(i + 3) * 0.1), 1.08 + hash(i) * 0.34, Math.sin(angle) * (0.12 + hash(i + 4) * 0.1)],
      [0.28 + hash(i) * 0.42, angle, 0.16 + hash(i + 1) * 0.32],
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
      if (child instanceof THREE.Mesh && child.material instanceof THREE.ShaderMaterial) {
        const opacity = child.material.uniforms.uOpacity;
        if (opacity) opacity.value = 0.5 + Math.sin(t * 13 + child.id) * 0.12;
      } else if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
        child.material.opacity = 0.58 + Math.sin(t * 13 + child.id) * 0.14;
      }
    }
    if (child.userData.emberFly === true && child instanceof THREE.Mesh) {
      const base = typeof child.userData.emberBaseY === "number" ? child.userData.emberBaseY : child.position.y;
      const rise = ((t * 0.35 + child.id * 0.17) % 1) * 0.28;
      child.position.y = base + rise;
      child.position.x += Math.sin(t * 5 + child.id) * 0.0008;
      const material = child.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissiveIntensity = 2.4 + Math.sin(t * 14 + child.id) * 0.9;
      }
    }
    if (child.userData.fireGlow === true && child instanceof THREE.Sprite) {
      const pulse = 0.92 + Math.sin(t * 10) * 0.08;
      const wide = child.scale.x > 0.7 || child.position.y > 0.24;
      child.scale.set((wide ? 0.86 : 0.7) * pulse, (wide ? 0.56 : 0.32) * pulse, 1);
      const material = child.material;
      if (material instanceof THREE.SpriteMaterial) {
        material.opacity = (wide ? 0.74 : 0.52) + Math.sin(t * 12) * 0.12;
      }
    }
    if (child.userData.ember === true && child instanceof THREE.Mesh) {
      const material = child.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissiveIntensity = 2.1 + Math.sin(t * 9 + child.id) * 0.7;
      }
    }
    if (child instanceof THREE.PointLight && child.userData.fireLight === true) {
      child.intensity = (child.distance > 6 ? 7.1 : 2.8) + Math.sin(t * 13) * 0.55 + Math.sin(t * 23) * 0.22;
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
  if (item instanceof THREE.ShaderMaterial) {
    const fireMap = item.uniforms.uMap?.value;
    if (fireMap instanceof THREE.Texture) fireMap.dispose();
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
