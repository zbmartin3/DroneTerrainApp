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
  const geometry = new THREE.SphereGeometry(radius, 28, 20);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  // Keep the PR #23 squash range so neighbouring stones still overlap.
  const squashX = 0.84 + hash(seed) * 0.3;
  const squashY = 0.64 + hash(seed + 1) * 0.26;
  const squashZ = 0.82 + hash(seed + 2) * 0.32;
  const fx = hash(seed + 3) * 2 - 1;
  const fy = 0.2 + hash(seed + 4) * 0.8;
  const fz = hash(seed + 5) * 2 - 1;
  const flen = Math.hypot(fx, fy, fz) || 1;
  const planes: Array<{ nx: number; ny: number; nz: number; dist: number }> = [];
  const planeCount = 2 + Math.floor(hash(seed + 9) * 2);
  for (let p = 0; p < planeCount; p += 1) {
    const nx = hash(seed + 10 + p * 3) * 2 - 1;
    const ny = hash(seed + 11 + p * 3) * 2 - 1;
    const nz = hash(seed + 12 + p * 3) * 2 - 1;
    const len = Math.hypot(nx, ny, nz) || 1;
    planes.push({
      nx: nx / len,
      ny: ny / len,
      nz: nz / len,
      // Clip only the outer silhouette so the packed ring stays closed.
      dist: radius * (0.83 + hash(seed + 40 + p) * 0.11),
    });
  }
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const n1 = noise3(x * 4.2, y * 4.2, z * 4.2, seed);
    const n2 = noise3(x * 9.6, y * 9.6, z * 9.6, seed + 3);
    const lump = 0.92 + n1 * 0.12 + n2 * 0.05;
    const chip = hash(seed + i * 0.17) > 0.91 ? 0.9 + hash(seed + i) * 0.07 : 1;
    const facing = nx * (fx / flen) + ny * (fy / flen) + nz * (fz / flen);
    const worn = facing > 0.55 ? 1 - (facing - 0.55) * 0.22 : 1;
    const flatten = y < 0 ? 0.7 : 0.95;
    let px = x * lump * chip * squashX * worn;
    let py = y * flatten * lump * chip * squashY * worn;
    let pz = z * lump * chip * squashZ * worn;
    for (const plane of planes) {
      const d = px * plane.nx + py * plane.ny + pz * plane.nz;
      if (d > plane.dist) {
        const pull = (d - plane.dist) * 0.96;
        px -= plane.nx * pull;
        py -= plane.ny * pull;
        pz -= plane.nz * pull;
      }
    }
    position.setXYZ(i, px, py, pz);
    const mineral = 0.86 + n1 * 0.16 + (hash(seed + i * 0.31) - 0.5) * 0.08;
    const underside = py < 0 ? 0.5 + 0.42 * Math.min(1, (py / radius + 1) * 0.7) : mineral;
    colors[i * 3] = underside * (0.96 + hash(seed + 8) * 0.08);
    colors[i * 3 + 1] = underside * 0.97;
    colors[i * 3 + 2] = underside * (0.9 + hash(seed + 11) * 0.08);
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
    const knot = Math.exp(-(knotSpan * knotSpan)) * (0.08 + hash(seed + 6) * 0.12);
    const knot2At = 0.38 + hash(seed + 8) * 0.38;
    const knot2Span = (along - knot2At) * 7.1;
    const knot2 = Math.exp(-(knot2Span * knot2Span)) * (0.04 + hash(seed + 9) * 0.07);
    if (radial < 1e-5) {
      position.setXYZ(i, ox, y, oz);
    } else {
      const angle = Math.atan2(z, x);
      const oval = 1 + Math.sin(angle * 2 + seed) * 0.1 + Math.cos(angle * 3 - seed) * 0.06;
      const barkRidge =
        Math.sin(angle * (5 + hash(seed + 10) * 3) + along * 8) * 0.11 +
        Math.sin(angle * 8 - along * 12 + seed) * 0.06;
      const grain = (hash(seed + Math.round(along * 11) * 2.4 + Math.round(angle * 2.1)) - 0.5) * 0.14;
      const swell = 1 + Math.sin(along * Math.PI) * (0.06 + hash(seed + 4) * 0.11) + knot + knot2 + grain + barkRidge;
      position.setX(i, Math.cos(angle) * radial * oval * swell + ox);
      position.setZ(i, Math.sin(angle) * radial * oval * swell + oz);
    }
    // Char is strongest at the burning end (local -Y) and fades along the log.
    const char = Math.max(0, 1 - along / 0.4);
    const crack = hash(seed + Math.round(along * 8) + i * 0.07) > 0.84 ? 0.14 : 0;
    const shade = 1 - char * 0.76 - crack;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade * (1 - char * 0.14);
    colors[i * 3 + 2] = shade * (1 - char * 0.2);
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
    const jag = 0.54 + hash(seed + i * 1.9) * 0.64;
    const chip = (hash(seed + i * 3.1) - 0.3) * radius * 0.86;
    const split = hash(seed + i * 4.7) > 0.8 ? 0.78 : 1;
    position.setXYZ(i, x * jag * split, y * jag * split, chip);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function leafVolumeGeometry(width: number, height: number, seed: number): THREE.BufferGeometry {
  const rows = 18;
  const cols = 12;
  const thickness = 0.026 + hash(seed) * 0.012;
  const bend = 0.072 + hash(seed + 2) * 0.055;
  const twist = (hash(seed + 4) - 0.5) * 0.34;
  const asym = 0.8 + hash(seed + 6) * 0.36;
  const lance = hash(seed + 7);
  const lobe = hash(seed + 11);
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfWidth = (t: number, side: number): number => {
    const oval = Math.pow(Math.sin(Math.PI * Math.max(0.07, Math.min(0.93, t))), 0.5);
    const spear = Math.sin(Math.PI * Math.pow(t, 0.7)) * (0.96 - t * 0.16);
    const heart = oval * (0.84 + 0.22 * Math.sin(t * Math.PI));
    let profile = lance > 0.84 ? spear : lance > 0.4 ? oval * (0.96 + 0.06 * (1 - t)) : heart;
    if (lobe > 0.42) {
      profile *= 1 + Math.sin(t * Math.PI * 2.1 + seed) * 0.12;
    }
    const serration = 1 + Math.sin(t * (7 + hash(seed + 5) * 4) + seed + side) * 0.045;
    const sideScale = side < 0 ? asym : 2 - asym;
    return width * 0.5 * Math.max(0.03, profile) * serration * sideScale;
  };
  const curlAt = (x: number, t: number): number =>
    Math.sin(t * Math.PI) * bend + Math.abs(x) * 0.18 + x * twist * 0.16;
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
        const ribU = (u - 0.5) * 6.4;
        const rib = Math.exp(-(ribU * ribU)) * Math.min(width, height) * 0.06;
        const lateral = Math.abs(Math.sin(t * 9 + seed)) * Math.abs(u - 0.5) * 0.01;
        positions.push(x, y, curlAt(x, t) + rib - lateral + face * thickness * 0.5);
        uvs.push(u, t);
        const yellow = hash(seed + 8);
        const edge = Math.abs(u - 0.5) * 2;
        const shadeU = (u - 0.5) * 7;
        const ribShade = 1 - Math.exp(-(shadeU * shadeU)) * 0.16;
        const veinLine = Math.abs(Math.sin(t * 8.4 + seed)) > 0.88 && edge < 0.9 ? 0.86 : 1;
        const rimSoft = 1 - Math.pow(edge, 2.4) * 0.08;
        colors.push(
          (0.5 + yellow * 0.36 + edge * 0.08 + (1 - t) * 0.04) * ribShade * veinLine * rimSoft,
          (0.76 + (1 - yellow) * 0.14 + hash(seed + 9) * 0.12) * ribShade * veinLine * rimSoft,
          (0.16 + hash(seed + 10) * 0.1) * ribShade * veinLine * rimSoft,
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
  for (let r = 0; r <= rings; r += 1) {
    const t = r / rings;
    const y = t * height;
    const belly = Math.sin(Math.min(1, t * 1.12) * Math.PI);
    const profile = belly * (1 - t * 0.24) * (0.8 + 0.2 * Math.sin(t * 5.8 + seed));
    const radius = width * 0.5 * Math.max(0.05, profile);
    const leanX =
      Math.sin(t * 2.4 + seed) * width * 0.3 * t +
      Math.sin(t * 7.2 + seed) * width * 0.08 +
      Math.sin(t * 12.4 + seed * 1.6) * width * 0.035;
    const leanZ = Math.cos(t * 1.9 + seed * 1.3) * width * 0.22 * t + Math.sin(t * 8.8 + seed) * width * 0.05;
    for (let i = 0; i < radial; i += 1) {
      const angle = (i / radial) * Math.PI * 2;
      const wobble =
        1 +
        Math.sin(angle * 2 + seed + t * 6) * 0.22 +
        Math.sin(angle * 5 - t * 10 + seed) * 0.13 +
        Math.sin(angle * 8 + t * 14 + seed) * 0.07 +
        (hash(seed + i * 1.7 + r * 0.4) - 0.5) * 0.08;
      positions.push(
        leanX + Math.cos(angle) * radius * wobble,
        y + Math.sin(angle * 3 + t * 8 + seed) * height * 0.018 * t,
        leanZ + Math.sin(angle) * radius * wobble,
      );
      uvs.push(i / radial, t);
      const core = Math.max(0, 1 - t * 1.32);
      const tip = Math.max(0, t - 0.4) / 0.6;
      const lick = 0.06 * Math.sin(angle * 3 + t * 7 + seed);
      colors.push(1, 0.22 + core * 0.64 - tip * 0.16 + lick, 0.02 + core * 0.18);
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
        float body = pow(facing, 0.5);
        float tip = smoothstep(1.0, 0.4, vAlong);
        vec4 fire = uHasMap > 0.5 ? texture2D(uMap, vec2(vUv.x, 1.0 - vAlong)) : vec4(1.0);
        float breakup = mix(1.0, max(fire.a, 0.42), 0.34);
        float lick = 0.82 + 0.18 * sin(vUv.x * 18.0 + vAlong * 11.0);
        float alpha = uOpacity * mix(0.14, 1.0, body) * mix(0.3, 1.0, tip) * breakup * lick;
        if (alpha < 0.03) discard;
        vec3 tint = mix(vColor, fire.rgb, 0.18 * uHasMap);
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
  const stoneTints = [0xffffff, 0xe8d8c4, 0xc4b8a8, 0x9a9488, 0xd4c4a4, 0xa8b090];
  const stoneRoughness = [0.97, 0.93, 0.96, 0.91, 0.98, 0.94];
  const stoneMaps = [
    stoneTexture(1.1),
    stoneTexture(2.4),
    stoneTexture(3.8),
    stoneTexture(5.2),
    stoneTexture(6.7),
    stoneTexture(8.1),
  ];
  const stoneRough = [
    stoneRoughnessTexture(1.1),
    stoneRoughnessTexture(2.4),
    stoneRoughnessTexture(3.8),
    stoneRoughnessTexture(5.2),
  ];
  const stones = stoneMaps.map((map, index) => {
    const material = standardMap(map, 0x6e675c, {
      roughness: stoneRoughness[index] ?? 0.95,
      metalness: 0.015,
      roughnessMap: stoneRough[index % stoneRough.length] ?? undefined,
      vertexColors: true,
    });
    material.color.set(map ? (stoneTints[index] ?? 0xffffff) : 0x6e675c);
    return material;
  });
  const ringRadius = FIREPIT_RADIUS_M - 0.1;
  const stoneShadow = contactShadowTexture();
  const addStoneContact = (sx: number, sy: number, sz: number, radius: number): void => {
    const material = new THREE.MeshBasicMaterial({
      map: stoneShadow ?? undefined,
      color: stoneShadow ? 0xffffff : 0x000000,
      transparent: true,
      opacity: stoneShadow ? 0.85 : 0.22,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.15, 16), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(sx, Math.max(0.01, sy - radius * 0.42), sz);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  };
  const outerCount = 18;
  const outerRadii = Array.from({ length: outerCount }, (_, i) => {
    const large = hash(i + 3) > 0.62;
    return large ? 0.118 + hash(i) * 0.052 : 0.068 + hash(i + 4) * 0.042;
  });
  const outerSteps = outerRadii.map((radius, i) => {
    const next = outerRadii[(i + 1) % outerCount] ?? radius;
    return (radius + next) * 0.78;
  });
  const outerSpan = outerSteps.reduce((sum, step) => sum + step, 0);
  let outerAngle = hash(1) * 0.18;
  for (let i = 0; i < outerCount; i += 1) {
    const radius = outerRadii[i] ?? 0.09;
    const center = ringRadius + radius * 0.08;
    const sx = Math.cos(outerAngle) * center;
    const sy = radius * 0.58;
    const sz = Math.sin(outerAngle) * center;
    addMesh(
      group,
      fieldstoneGeometry(i + 1, radius),
      stones[i % stones.length] ?? stones[0]!,
      [sx, sy, sz],
      [hash(i) * 0.5, outerAngle, hash(i + 4) * 0.42],
    );
    addStoneContact(sx, sy, sz, radius);
    outerAngle += ((outerSteps[i] ?? radius) / outerSpan) * Math.PI * 2;
  }
  const stackCount = 14;
  const stackRadii = Array.from({ length: stackCount }, (_, i) => 0.05 + hash(i + 20) * 0.055);
  const stackSteps = stackRadii.map((radius, i) => {
    const next = stackRadii[(i + 1) % stackCount] ?? radius;
    return (radius + next) * 0.74;
  });
  const stackSpan = stackSteps.reduce((sum, step) => sum + step, 0);
  let stackAngle = 0.14 + hash(11) * 0.1;
  for (let i = 0; i < stackCount; i += 1) {
    const radius = stackRadii[i] ?? 0.06;
    const center = ringRadius - 0.03;
    const sx = Math.cos(stackAngle) * center;
    const sy = 0.176 + hash(i) * 0.04;
    const sz = Math.sin(stackAngle) * center;
    addMesh(
      group,
      fieldstoneGeometry(i + 40, radius),
      stones[(i + 2) % stones.length] ?? stones[0]!,
      [sx, sy, sz],
      [0.16 + hash(i) * 0.22, stackAngle, 0.1 + hash(i + 2) * 0.22],
    );
    addStoneContact(sx, sy, sz, radius * 0.9);
    stackAngle += ((stackSteps[i] ?? radius) / stackSpan) * Math.PI * 2;
  }
  for (let i = 0; i < 10; i += 1) {
    const angle = ((i + 0.5) / 10) * Math.PI * 2 + hash(i + 30) * 0.08;
    const radius = 0.038 + hash(i + 33) * 0.028;
    const sx = Math.cos(angle) * (ringRadius - 0.012);
    const sy = 0.09 + hash(i) * 0.03;
    const sz = Math.sin(angle) * (ringRadius - 0.012);
    addMesh(
      group,
      fieldstoneGeometry(i + 70, radius),
      stones[(i + 4) % stones.length] ?? stones[0]!,
      [sx, sy, sz],
      [0.22 + hash(i) * 0.2, angle, 0.14 + hash(i + 2) * 0.18],
    );
    addStoneContact(sx, sy, sz, radius * 0.85);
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
    emissive: 0x5a220c,
    emissiveIntensity: 0.32,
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
    emissiveIntensity: 0.78,
    vertexColors: true,
  });
  if (!char.map) char.color.set(0x1c1612);
  addLog(group, barks[0]!, ends[0]!, char, 0.15, 0.178, 0.04, 0.42, 0.52, 0.036, 0.074, 1.2);
  addLog(group, barks[1]!, ends[1]!, char, -0.14, 0.17, -0.05, 1.18, 0.43, 0.058, 0.049, 2.4);
  addLog(group, barks[2]!, ends[2]!, char, 0.02, 0.194, 0.12, 2.15, 0.38, 0.03, 0.055, 3.6);
  addLog(group, barks[3]!, ends[0]!, char, -0.03, 0.216, -0.11, 0.68, 0.47, 0.05, 0.038, 4.8);

  const flames = [
    flameMaterial(0.64, false, 1.1),
    flameMaterial(0.58, false, 2.4),
    flameMaterial(0.52, false, 3.8),
    flameMaterial(0.48, false, 5.2),
  ];
  addFlameTongue(group, flames[0]!, 0.06, 0.2, 0.03, 0.25, 0.24, 0.5, 0.12, 1.1);
  addFlameTongue(group, flames[1]!, -0.07, 0.2, 0.04, 1.2, 0.2, 0.36, -0.16, 2.4);
  addFlameTongue(group, flames[2]!, 0.02, 0.2, -0.06, 2.3, 0.22, 0.44, 0.16, 3.8);
  addFlameTongue(group, flames[3]!, -0.02, 0.2, -0.015, 0.75, 0.16, 0.28, 0.08, 5.2);
  addFlameTongue(group, flames[0]!, 0.08, 0.2, -0.035, 1.7, 0.14, 0.22, -0.12, 6.1);
  addFlameTongue(group, flames[1]!, -0.075, 0.2, 0.015, 2.7, 0.13, 0.2, 0.14, 7.4);
  const core = addFlameTongue(group, flameMaterial(0.72, false, 8.2), 0.0, 0.2, 0.0, 0.4, 0.12, 0.3, 0.02, 8.2);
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
  glow.position.set(0, 0.28, 0);
  glow.userData.fireGlow = true;
  group.add(glow);
  const bowlGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap ?? undefined,
      color: 0xff6a18,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  bowlGlow.scale.set(0.72, 0.34, 1);
  bowlGlow.position.set(0, 0.18, 0);
  bowlGlow.userData.fireGlow = true;
  group.add(bowlGlow);

  const light = new THREE.PointLight(0xff6a1a, 9.4, 8.6, 2);
  light.position.set(0, 0.42, 0);
  light.castShadow = false;
  light.userData.fireLight = true;
  group.add(light);
  const fill = new THREE.PointLight(0xff7a28, 4.4, 3.8, 2);
  fill.position.set(0, 0.22, 0);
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
      roughness: 0.7,
      metalness: 0.0,
      emissive: 0x1e3412,
      emissiveIntensity: 0.12,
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
      [0.18 + hash(i) * 1.05, angle + hash(i + 3) * 1.4, 0.12 + hash(i + 5) * 0.95],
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
      [0.38 + hash(i) * 0.52, angle, 0.22 + hash(i + 1) * 0.4],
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
      const wide = child.scale.x > 0.78 || child.position.y > 0.24;
      child.scale.set((wide ? 0.86 : 0.72) * pulse, (wide ? 0.56 : 0.34) * pulse, 1);
      const material = child.material;
      if (material instanceof THREE.SpriteMaterial) {
        material.opacity = (wide ? 0.74 : 0.56) + Math.sin(t * 12) * 0.12;
      }
    }
    if (child.userData.ember === true && child instanceof THREE.Mesh) {
      const material = child.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissiveIntensity = 2.1 + Math.sin(t * 9 + child.id) * 0.7;
      }
    }
    if (child instanceof THREE.PointLight && child.userData.fireLight === true) {
      child.intensity = (child.distance > 6 ? 7.0 : 2.8) + Math.sin(t * 13) * 0.55 + Math.sin(t * 23) * 0.22;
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
