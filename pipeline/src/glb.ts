import fs from "node:fs";
import path from "node:path";

import { Document, NodeIO, type Primitive } from "@gltf-transform/core";

import { runCommand } from "./command.ts";
import { JobError } from "./errors.ts";
import type { BoundsMeters } from "./metadata.ts";

export interface MeshStats {
  readonly vertices: number;
  readonly triangles: number;
  readonly bounds_meters: BoundsMeters;
  readonly bbox_center: readonly [number, number, number];
  readonly centroid: readonly [number, number, number];
  readonly centroid_distance_m: number;
  readonly bbox_center_distance_m: number;
  readonly extents_m: readonly [number, number, number];
  readonly y_is_smallest_extent: boolean;
  readonly byte_size: number;
  readonly tolerance_m: number;
  readonly centered: boolean;
}

/**
 * D1 pass criterion. Each component of the axis-aligned bbox midpoint must
 * lie within this distance of 0. The vertex centroid is reported on
 * MeshStats and is not part of `centered`.
 */
export const CENTER_TOLERANCE_M = 0.01;

interface ObjModel {
  readonly vertices: Float64Array;
  readonly uvs: Float64Array;
  readonly normals: Float64Array;
  readonly groups: readonly ObjGroup[];
}

interface ObjGroup {
  readonly material: string;
  readonly corners: ReadonlyArray<readonly [number, number, number]>;
}

function parseCorner(token: string): readonly [number, number, number] {
  const bits = token.split("/");
  const vertex = Number(bits[0]);
  const uv = bits[1] === undefined || bits[1] === "" ? 0 : Number(bits[1]);
  const normal = bits[2] === undefined || bits[2] === "" ? 0 : Number(bits[2]);
  if (!Number.isInteger(vertex) || vertex <= 0) throw new JobError(`bad OBJ corner ${token}`);
  return [vertex - 1, uv > 0 ? uv - 1 : -1, normal > 0 ? normal - 1 : -1];
}

function parseObj(filePath: string): ObjModel {
  const text = fs.readFileSync(filePath, "utf8");
  const vertices: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const groups = new Map<string, Array<readonly [number, number, number]>>();
  let material = "_";
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    const kind = parts[0];
    if (kind === "v") vertices.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    else if (kind === "vt") uvs.push(Number(parts[1]), Number(parts[2]));
    else if (kind === "vn") normals.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    else if (kind === "usemtl") material = parts.slice(1).join(" ");
    else if (kind === "f") {
      const corners = parts.slice(1).map(parseCorner);
      if (corners.length < 3) continue;
      const bucket = groups.get(material) ?? [];
      for (let index = 1; index < corners.length - 1; index += 1) {
        bucket.push(corners[0]!, corners[index]!, corners[index + 1]!);
      }
      groups.set(material, bucket);
    }
  }
  if (vertices.length < 9) throw new JobError(`OBJ has no vertices: ${filePath}`);
  return {
    vertices: Float64Array.from(vertices),
    uvs: Float64Array.from(uvs),
    normals: Float64Array.from(normals),
    groups: [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, corners]) => ({ material: name, corners })),
  };
}

function loadMtl(objPath: string): Map<string, string> {
  const text = fs.readFileSync(objPath, "utf8");
  const mtllib = text.split(/\r?\n/).find((line) => line.startsWith("mtllib "));
  if (mtllib === undefined) return new Map();
  const mtlPath = path.join(path.dirname(objPath), mtllib.slice("mtllib ".length).trim());
  const textures = new Map<string, string>();
  let current = "";
  for (const rawLine of fs.readFileSync(mtlPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("newmtl ")) current = line.slice("newmtl ".length).trim();
    else if (line.startsWith("map_Kd ") && current !== "") {
      textures.set(current, path.resolve(path.dirname(mtlPath), line.slice("map_Kd ".length).trim()));
    }
  }
  return textures;
}

export function crsFromHeader(header: string): string {
  const match = /^WGS84 UTM (\d+)([NS])$/i.exec(header);
  if (match === null) return header;
  const zone = Number(match[1]);
  const south = match[2]!.toUpperCase() === "S";
  return `EPSG:${(south ? 32700 : 32600) + zone}`;
}

export function readGeoref(projectDir: string): { crs: string; east: number; north: number } {
  const coordsPath = path.join(projectDir, "odm_georeferencing", "coords.txt");
  if (!fs.existsSync(coordsPath)) throw new JobError(`missing ${coordsPath}`);
  const [header = "", offsetLine = ""] = fs.readFileSync(coordsPath, "utf8").split(/\r?\n/);
  const [eastText, northText] = offsetLine.trim().split(/\s+/);
  const east = Number(eastText);
  const north = Number(northText);
  if (!Number.isFinite(east) || !Number.isFinite(north)) {
    throw new JobError(`coords.txt offset is not two numbers: ${offsetLine}`);
  }
  return { crs: crsFromHeader(header.trim()), east, north };
}

export function readGsdCm(projectDir: string, taskOutput: string): number {
  const tfw = path.join(projectDir, "odm_orthophoto", "odm_orthophoto.tfw");
  if (fs.existsSync(tfw)) {
    const pixel = Number(fs.readFileSync(tfw, "utf8").split(/\r?\n/)[0]);
    if (Number.isFinite(pixel) && Math.abs(pixel) > 0) return Math.abs(pixel) * 100;
  }
  const match = /GSD:\s*([0-9]*\.?[0-9]+)\s*cm/i.exec(taskOutput);
  if (match !== null) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  throw new JobError("could not read a positive gsd_cm from the orthophoto world file or the ODM log");
}

export function findTexturedObj(projectDir: string): string {
  const candidates = [
    path.join(projectDir, "odm_texturing", "odm_textured_model_geo.obj"),
    path.join(projectDir, "odm_texturing_25d", "odm_textured_model_geo.obj"),
  ].filter((candidate) => fs.existsSync(candidate));
  if (candidates.length === 0) throw new JobError(`no textured OBJ under ${projectDir}`);
  candidates.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
  return candidates[0]!;
}

export function findOrthophoto(projectDir: string): string | null {
  const candidate = path.join(projectDir, "odm_orthophoto", "odm_orthophoto.tif");
  return fs.existsSync(candidate) ? candidate : null;
}

function boundsOf(points: ReadonlyArray<readonly [number, number, number]>): {
  center: [number, number, number];
} {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], point[axis]!);
      max[axis] = Math.max(max[axis], point[axis]!);
    }
  }
  return { center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] };
}

/**
 * ODM geo OBJ is Z-up (X east, Y north, Z up) with the projected offset
 * removed from X/Y. glTF is Y-up: (x, z, -y). The bbox center of that frame
 * is subtracted. origin_offset_xyz is the projected point
 * [easting, northing, elevation] that lands on local [0, 0, 0].
 */
export async function writeCenteredGlb(input: {
  readonly objPath: string;
  readonly outputPath: string;
  readonly eastOffset: number;
  readonly northOffset: number;
  /** Longest side of an embedded texture. Omit to embed the ODM image unchanged. */
  readonly maxTextureEdge?: number;
}): Promise<{ stats: MeshStats; origin_offset_xyz: readonly [number, number, number] }> {
  const model = parseObj(input.objPath);
  const textures = loadMtl(input.objPath);
  const embedded = new Map<string, string>();
  const temporary: string[] = [];
  for (const texturePath of new Set(textures.values())) {
    const capped = await capTextureEdge(texturePath, input.maxTextureEdge);
    embedded.set(texturePath, capped.path);
    if (capped.temporary) temporary.push(capped.path);
  }
  const seen = new Set<number>();
  const unique: Array<[number, number, number]> = [];
  const corners: Array<readonly [number, number, number]> = [];
  for (const group of model.groups) {
    for (const corner of group.corners) {
      const vertexIndex = corner[0];
      const x = model.vertices[vertexIndex * 3];
      const y = model.vertices[vertexIndex * 3 + 1];
      const z = model.vertices[vertexIndex * 3 + 2];
      if (x === undefined || y === undefined || z === undefined) {
        throw new JobError(`OBJ corner ${vertexIndex} is outside the vertex list`);
      }
      const yup: [number, number, number] = [x, z, -y];
      corners.push(yup);
      if (!seen.has(vertexIndex)) {
        seen.add(vertexIndex);
        unique.push(yup);
      }
    }
  }
  if (corners.length === 0) throw new JobError(`OBJ has no faces: ${input.objPath}`);
  const { center } = boundsOf(unique);
  const origin: [number, number, number] = [
    input.eastOffset + center[0],
    input.northOffset - center[2],
    center[1],
  ];

  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene("terrain");
  const mesh = document.createMesh("terrain");
  let cursor = 0;
  for (const group of model.groups) {
    const count = group.corners.length;
    const positions = new Float32Array(count * 3);
    const texcoords = new Float32Array(count * 2);
    const normalValues = new Float32Array(count * 3);
    let hasNormals = true;
    for (let index = 0; index < count; index += 1) {
      const source = corners[cursor]!;
      cursor += 1;
      positions[index * 3] = source[0] - center[0];
      positions[index * 3 + 1] = source[1] - center[1];
      positions[index * 3 + 2] = source[2] - center[2];
      const uvIndex = group.corners[index]![1];
      if (uvIndex >= 0) {
        texcoords[index * 2] = model.uvs[uvIndex * 2] ?? 0;
        texcoords[index * 2 + 1] = 1 - (model.uvs[uvIndex * 2 + 1] ?? 0);
      }
      const normalIndex = group.corners[index]![2];
      if (normalIndex < 0) hasNormals = false;
      else {
        const nx = model.normals[normalIndex * 3] ?? 0;
        const ny = model.normals[normalIndex * 3 + 1] ?? 0;
        const nz = model.normals[normalIndex * 3 + 2] ?? 0;
        const length = Math.hypot(nx, nz, -ny) || 1;
        normalValues[index * 3] = nx / length;
        normalValues[index * 3 + 1] = nz / length;
        normalValues[index * 3 + 2] = -ny / length;
      }
    }
    const primitive = document
      .createPrimitive()
      .setAttribute("POSITION", document.createAccessor().setType("VEC3").setArray(positions).setBuffer(buffer))
      .setAttribute("TEXCOORD_0", document.createAccessor().setType("VEC2").setArray(texcoords).setBuffer(buffer));
    if (hasNormals) {
      primitive.setAttribute(
        "NORMAL",
        document.createAccessor().setType("VEC3").setArray(normalValues).setBuffer(buffer),
      );
    }
    attachTexture(document, primitive, embedded.get(textures.get(group.material) ?? "") ?? textures.get(group.material), group.material);
    mesh.addPrimitive(primitive);
  }
  scene.addChild(document.createNode("terrain").setMesh(mesh));
  document.getRoot().setDefaultScene(scene);
  document.getRoot().getAsset().generator = "drone-terrain-pipeline";
  fs.mkdirSync(path.dirname(input.outputPath), { recursive: true });
  try {
    await new NodeIO().write(input.outputPath, document);
  } finally {
    for (const file of temporary) fs.rmSync(file, { force: true });
  }
  const stats = await readGlbStats(input.outputPath, unique.length);
  return { stats, origin_offset_xyz: origin };
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Shrink a PNG's long side with `sips` so the preview glb can stay under 30 MB.
 * Vertex positions are not read or written here.
 */
async function capTextureEdge(
  texturePath: string,
  maxEdge: number | undefined,
): Promise<{ path: string; temporary: boolean }> {
  if (maxEdge === undefined || !Number.isFinite(maxEdge) || maxEdge < 1) {
    return { path: texturePath, temporary: false };
  }
  const header = Buffer.alloc(24);
  const handle = fs.openSync(texturePath, "r");
  try {
    fs.readSync(handle, header, 0, 24, 0);
  } finally {
    fs.closeSync(handle);
  }
  if (!header.subarray(0, 8).equals(PNG_MAGIC)) return { path: texturePath, temporary: false };
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  if (Math.max(width, height) <= maxEdge) return { path: texturePath, temporary: false };
  const out = path.join(path.dirname(texturePath), `.embed-${maxEdge}-${path.basename(texturePath)}`);
  await runCommand("sips", ["-Z", String(Math.round(maxEdge)), texturePath, "--out", out]);
  return { path: out, temporary: true };
}

function attachTexture(document: Document, primitive: Primitive, texturePath: string | undefined, name: string): void {
  if (texturePath === undefined || !fs.existsSync(texturePath)) return;
  const image = new Uint8Array(fs.readFileSync(texturePath));
  const lower = texturePath.toLowerCase();
  const mime = lower.endsWith(".png") ? "image/png" : "image/jpeg";
  const texture = document.createTexture(name).setImage(image).setMimeType(mime);
  primitive.setMaterial(
    document
      .createMaterial(name)
      .setDoubleSided(true)
      .setMetallicFactor(0)
      .setRoughnessFactor(1)
      .setBaseColorTexture(texture),
  );
}

export async function readGlbStats(glbPath: string, uniqueVertices: number): Promise<MeshStats> {
  const document = await new NodeIO().read(glbPath);
  const positions: number[] = [];
  let triangles = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute("POSITION");
      const array = position?.getArray();
      if (array === null || array === undefined) continue;
      const indices = primitive.getIndices()?.getArray();
      if (indices === null || indices === undefined) {
        for (const value of array) positions.push(value);
        triangles += array.length / 9;
      } else {
        for (const index of indices) {
          positions.push(array[index * 3] ?? 0, array[index * 3 + 1] ?? 0, array[index * 3 + 2] ?? 0);
        }
        triangles += indices.length / 3;
      }
    }
  }
  if (positions.length < 9) throw new JobError(`glb has no positions: ${glbPath}`);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const centroid: [number, number, number] = [0, 0, 0];
  const deduped = new Map<string, [number, number, number]>();
  for (let index = 0; index < positions.length; index += 3) {
    const point: [number, number, number] = [positions[index] ?? 0, positions[index + 1] ?? 0, positions[index + 2] ?? 0];
    const key = point.map((value) => value.toFixed(5)).join(",");
    if (!deduped.has(key)) deduped.set(key, point);
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  for (const point of deduped.values()) {
    centroid[0] += point[0];
    centroid[1] += point[1];
    centroid[2] += point[2];
  }
  const uniqueCount = deduped.size || 1;
  centroid[0] /= uniqueCount;
  centroid[1] /= uniqueCount;
  centroid[2] /= uniqueCount;
  const bboxCenter: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const extents: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const bboxDistance = Math.hypot(bboxCenter[0], bboxCenter[1], bboxCenter[2]);
  const centroidDistance = Math.hypot(centroid[0], centroid[1], centroid[2]);
  return {
    vertices: uniqueVertices,
    triangles,
    bounds_meters: { min_xyz: min, max_xyz: max },
    bbox_center: bboxCenter,
    centroid,
    centroid_distance_m: centroidDistance,
    bbox_center_distance_m: bboxDistance,
    extents_m: extents,
    y_is_smallest_extent: extents[1] <= extents[0] && extents[1] <= extents[2],
    byte_size: fs.statSync(glbPath).size,
    tolerance_m: CENTER_TOLERANCE_M,
    centered: bboxCenter.every((value) => Math.abs(value) <= CENTER_TOLERANCE_M),
  };
}
