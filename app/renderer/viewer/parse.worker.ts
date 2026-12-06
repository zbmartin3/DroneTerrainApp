import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { robustExtentFromPositions, type RobustExtent } from "../../shared/frame.ts";
import type { WorkerInbound, WorkerOutbound } from "./protocol.ts";

interface ParseScope {
  onmessage: ((event: MessageEvent<WorkerInbound>) => void) | null;
  postMessage: (message: WorkerOutbound, transfer?: Transferable[]) => void;
}

const scope = self as unknown as ParseScope;

/** Unindexed triangles stay aligned when a large mesh is split across frames. */
const CHUNK_VERTICES = 300_000;

let parts: ArrayBuffer[] = [];
let parsing = false;

function post(message: WorkerOutbound, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : "The terrain model could not be read.";
  const clean = raw.replace(/\s+/g, " ").trim().slice(0, 240);
  return clean.length > 0 ? clean : "The terrain model could not be read.";
}

function packedAttribute(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null | undefined,
): Float32Array | null {
  if (!attribute) return null;
  const interleaved = attribute instanceof THREE.InterleavedBufferAttribute;
  const array = interleaved ? null : attribute.array;
  if (array instanceof Float32Array && array.length === attribute.count * attribute.itemSize) {
    return new Float32Array(array);
  }
  const out = new Float32Array(attribute.count * attribute.itemSize);
  for (let index = 0; index < attribute.count; index += 1) {
    for (let component = 0; component < attribute.itemSize; component += 1) {
      out[index * attribute.itemSize + component] = attribute.getComponent(index, component);
    }
  }
  return out;
}

function bitmapFrom(mesh: THREE.Mesh): ImageBitmap | null {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!material || !("map" in material)) return null;
  const map = material.map;
  if (!map || !(map instanceof THREE.Texture)) return null;
  const image: unknown = map.image;
  if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) return image;
  return null;
}

interface ExtractedMesh {
  position: Float32Array;
  normal: Float32Array | null;
  uv: Float32Array | null;
  bitmap: ImageBitmap | null;
}

function extractMesh(mesh: THREE.Mesh): ExtractedMesh | null {
  const position = packedAttribute(mesh.geometry.getAttribute("position"));
  if (position === null || position.length < 9) return null;
  let normal = packedAttribute(mesh.geometry.getAttribute("normal"));
  if (normal === null || normal.length !== position.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.computeVertexNormals();
    normal = packedAttribute(geometry.getAttribute("normal"));
    geometry.dispose();
  }
  const uv = packedAttribute(mesh.geometry.getAttribute("uv"));
  const usableUv = uv !== null && uv.length === (position.length / 3) * 2 ? uv : null;
  return { position, normal, uv: usableUv, bitmap: bitmapFrom(mesh) };
}

function postChunks(
  mesh: ExtractedMesh,
  imageIndex: number,
  chunkIndex: { value: number },
  chunkCount: number,
): void {
  const vertices = mesh.position.length / 3;
  const step = CHUNK_VERTICES - (CHUNK_VERTICES % 3);
  for (let start = 0; start < vertices; start += step) {
    const count = Math.min(step, vertices - start);
    const aligned = count - (count % 3);
    if (aligned <= 0) continue;
    const position = mesh.position.subarray(start * 3, (start + aligned) * 3);
    const positionCopy = new Float32Array(position);
    const normalCopy =
      mesh.normal === null ? null : new Float32Array(mesh.normal.subarray(start * 3, (start + aligned) * 3));
    const uvCopy = mesh.uv === null ? null : new Float32Array(mesh.uv.subarray(start * 2, (start + aligned) * 2));
    const transfer: Transferable[] = [positionCopy.buffer];
    if (normalCopy) transfer.push(normalCopy.buffer);
    if (uvCopy) transfer.push(uvCopy.buffer);
    post(
      {
        type: "mesh",
        imageIndex,
        chunkIndex: chunkIndex.value,
        chunkCount,
        position: positionCopy,
        normal: normalCopy,
        uv: uvCopy,
      },
      transfer,
    );
    chunkIndex.value += 1;
  }
}

function chunkCountOf(meshes: readonly ExtractedMesh[]): number {
  const step = CHUNK_VERTICES - (CHUNK_VERTICES % 3);
  let count = 0;
  for (const mesh of meshes) {
    const vertices = mesh.position.length / 3;
    for (let start = 0; start < vertices; start += step) {
      const aligned = Math.min(step, vertices - start);
      if (aligned - (aligned % 3) > 0) count += 1;
    }
  }
  return count;
}

function release(scene: THREE.Object3D): void {
  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const material of materials) material.dispose();
  });
}

function publish(gltf: { scene: THREE.Group }): void {
  const meshes: ExtractedMesh[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const extracted = extractMesh(obj);
    if (extracted) meshes.push(extracted);
  });
  if (meshes.length === 0) {
    release(gltf.scene);
    post({ type: "error", message: "The model has no terrain mesh." });
    return;
  }
  const extent: RobustExtent = robustExtentFromPositions(meshes.map((mesh) => mesh.position));
  post({ type: "extent", extent });

  const images: ImageBitmap[] = [];
  const imageIndex = new Map<ImageBitmap, number>();
  for (const mesh of meshes) {
    if (mesh.bitmap === null) continue;
    if (imageIndex.has(mesh.bitmap)) continue;
    const index = images.length;
    imageIndex.set(mesh.bitmap, index);
    images.push(mesh.bitmap);
  }
  for (let index = 0; index < images.length; index += 1) {
    const bitmap = images[index];
    if (!bitmap) continue;
    post({ type: "image", index, bitmap }, [bitmap]);
  }

  const totalChunks = chunkCountOf(meshes);
  const cursor = { value: 0 };
  let vertices = 0;
  for (const mesh of meshes) {
    vertices += mesh.position.length / 3;
    const index = mesh.bitmap === null ? -1 : (imageIndex.get(mesh.bitmap) ?? -1);
    postChunks(mesh, index, cursor, totalChunks);
  }
  release(gltf.scene);
  post({ type: "done", vertices });
}

function parseModel(buffers: ArrayBuffer[]): void {
  let total = 0;
  for (const buffer of buffers) total += buffer.byteLength;
  if (total < 12) {
    post({ type: "error", message: "The terrain model file is empty." });
    return;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const buffer of buffers) {
    bytes.set(new Uint8Array(buffer), offset);
    offset += buffer.byteLength;
  }
  const loader = new GLTFLoader();
  try {
    loader.parse(
      bytes.buffer,
      "",
      (gltf) => {
        try {
          publish(gltf);
        } catch (error) {
          post({ type: "error", message: errorText(error) });
        }
      },
      (error) => {
        post({ type: "error", message: errorText(error) });
      },
    );
  } catch (error) {
    post({ type: "error", message: errorText(error) });
  }
}

scope.onmessage = (event: MessageEvent<WorkerInbound>) => {
  const message = event.data;
  if (message === null || typeof message !== "object") return;
  if (message.type === "bytes") {
    if (!parsing) parts.push(message.buffer);
    return;
  }
  if (message.type === "cancel") {
    parts = [];
    parsing = false;
    return;
  }
  if (message.type === "finish") {
    if (parsing) return;
    parsing = true;
    const buffers = parts;
    parts = [];
    parseModel(buffers);
    parsing = false;
  }
};

post({ type: "ready" });
