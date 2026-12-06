import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { cameraFit, exaggeratedBox, frameBox, northArrow, type FrameBox, type RobustExtent } from "../../shared/frame.ts";
import { measurePoints, type Measurement } from "../../shared/measure.ts";
import type { BoundsMeters } from "../../shared/types.ts";
import { streamModel } from "./download.ts";
import type { MeshPayload, WorkerOutbound } from "./protocol.ts";

export interface TerrainReady {
  readonly loadMs: number;
  readonly maxStallMs: number;
  readonly vertices: number;
}

export interface MeasureUpdate {
  readonly count: number;
  readonly reading: Measurement | null;
  readonly elevationA: number | null;
}

export interface TerrainMount {
  readonly canvas: HTMLCanvasElement;
  readonly url: string;
  readonly bounds: BoundsMeters;
  readonly origin: readonly [number, number, number];
  readonly onProgress: (label: string) => void;
  readonly onReady: (info: TerrainReady) => void;
  readonly onError: (message: string) => void;
  readonly onStall: (maxStallMs: number) => void;
  readonly onMeasurement: (update: MeasureUpdate) => void;
}

/**
 * One WebGL view of a job. GLTFLoader runs in a worker. This thread uploads
 * one geometry chunk per frame so a large model does not freeze the renderer.
 */
export class TerrainSession {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.05, 5000);
  private readonly controls: OrbitControls;
  private readonly content = new THREE.Group();
  private readonly worker: Worker;
  private readonly abort = new AbortController();
  private readonly started = performance.now();
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();
  private readonly textures = new Set<THREE.Texture>();
  private readonly bitmaps = new Map<number, ImageBitmap>();
  private readonly queue: MeshPayload[] = [];
  private disposed = false;
  private failed = false;
  private framed = false;
  private loadDone = false;
  private exaggeration = 1;
  private lastBox: FrameBox | null = null;
  private vertices = 0;
  private maxStallMs = 0;
  private reportedStall = 0;
  private stallExpected = 0;
  private lastFrame = 0;
  private north: THREE.Object3D | null = null;
  private readonly stallTimer: number;
  private readonly resizeObserver: ResizeObserver;
  private readonly raycaster = new THREE.Raycaster();
  private readonly picks: THREE.Vector3[] = [];
  private readonly pickMarkers: THREE.Mesh[] = [];
  private picking = false;
  private wireframe = false;
  private markerRadius = 0.8;
  private pointerDown: { x: number; y: number } | null = null;
  private readonly onPointerDown = (event: PointerEvent): void => {
    this.pointerDown = { x: event.clientX, y: event.clientY };
  };
  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.picking || this.pointerDown === null) return;
    const dx = event.clientX - this.pointerDown.x;
    const dy = event.clientY - this.pointerDown.y;
    this.pointerDown = null;
    if (dx * dx + dy * dy > 16) return;
    this.pick(event);
  };

  constructor(private readonly options: TerrainMount) {
    const canvas = options.canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setClearColor(0x1a2428, 1);
    this.content.name = "terrain";
    this.content.scale.set(1, 1, 1);
    this.scene.add(this.content);
    this.addLights();
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(0, 40, 90);
    this.camera.lookAt(0, 0, 0);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.95;
    this.controls.target.set(0, 0, 0);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    this.resize();
    this.stallTimer = window.setInterval(() => this.sampleStall(), 100);
    this.renderer.setAnimationLoop(() => this.frame());
    this.worker = new Worker(new URL("./parse.worker.ts", import.meta.url), {
      type: "module",
      name: "terrain-parse",
    });
    this.worker.onmessage = (event: MessageEvent<WorkerOutbound>) => this.onWorker(event.data);
    this.worker.onerror = () => this.fail("The terrain model could not be read.");
    void this.pump();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.options.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.options.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.clearPicks();
    this.worker.postMessage({ type: "cancel" });
    this.worker.terminate();
    window.clearInterval(this.stallTimer);
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.removeNorth();
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries.clear();
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    for (const texture of this.textures) {
      const image: unknown = texture.image;
      texture.dispose();
      if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) image.close();
    }
    this.textures.clear();
    for (const bitmap of this.bitmaps.values()) bitmap.close();
    this.bitmaps.clear();
    this.scene.clear();
    this.renderer.dispose();
    try {
      this.renderer.forceContextLoss();
    } catch {
      // The context may already be gone.
    }
  }

  private addLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xd5dde6, 0x3a332c, 0.72));
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.16));
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.75);
    sun.position.set(-90, 150, 36);
    this.scene.add(sun);
    this.scene.add(sun.target);
    const fill = new THREE.DirectionalLight(0xc9d6e4, 0.42);
    fill.position.set(70, 48, -24);
    this.scene.add(fill);
  }

  private async pump(): Promise<void> {
    try {
      await this.waitUntilReady();
      if (this.disposed) return;
      await streamModel(this.options.url, this.worker, (loaded, total) => {
        if (this.disposed) return;
        const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
        this.options.onProgress(percent === null ? "Loading the model…" : `Loading the model… ${percent}%`);
      }, this.abort.signal);
      if (!this.disposed) this.options.onProgress("Reading the terrain model…");
    } catch (error) {
      if (this.disposed || this.abort.signal.aborted) return;
      const message = error instanceof Error ? error.message : "The terrain model could not be read.";
      this.fail(message);
    }
  }

  private waitUntilReady(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("The terrain model could not be read.")), 20_000);
      const listen = (event: MessageEvent<WorkerOutbound>) => {
        if (event.data?.type !== "ready") return;
        window.clearTimeout(timer);
        this.worker.removeEventListener("message", listen);
        resolve();
      };
      this.worker.addEventListener("message", listen);
    });
  }

  private onWorker(message: WorkerOutbound): void {
    if (this.disposed || this.failed || message === null || typeof message !== "object") return;
    if (message.type === "extent") {
      this.applyFrame(message.extent);
      return;
    }
    if (message.type === "image") {
      this.bitmaps.set(message.index, message.bitmap);
      return;
    }
    if (message.type === "mesh") {
      this.queue.push(message);
      return;
    }
    if (message.type === "done") {
      this.vertices = message.vertices;
      this.loadDone = true;
      return;
    }
    if (message.type === "error") this.fail(message.message);
  }

  private applyFrame(extent: RobustExtent): void {
    this.lastBox = frameBox(this.options.bounds, extent);
    this.fit(this.lastBox);
    this.framed = true;
  }

  /** Y scale only. The camera is fitted again so the taller ground stays in frame. */
  setExaggeration(value: number): void {
    if (!Number.isFinite(value)) return;
    this.exaggeration = Math.min(4, Math.max(1, value));
    this.content.scale.set(1, this.exaggeration, 1);
    this.content.updateMatrixWorld(true);
    if (this.lastBox) this.fit(this.lastBox);
  }

  private fit(box: FrameBox): void {
    const scaled = exaggeratedBox(box, this.exaggeration);
    const fit = cameraFit(scaled, {
      fovDeg: this.camera.fov,
      aspect: this.camera.aspect > 0 ? this.camera.aspect : 1,
      fill: 0.98,
    });
    this.camera.near = fit.near;
    this.camera.far = fit.far;
    this.camera.position.set(fit.position[0], fit.position[1], fit.position[2]);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(fit.target[0], fit.target[1], fit.target[2]);
    this.camera.updateProjectionMatrix();
    this.controls.target.set(fit.target[0], fit.target[1], fit.target[2]);
    this.controls.update();
    this.placeNorth(scaled);
    const span = Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2], 1);
    this.markerRadius = Math.max(span * 0.008, 0.35);
  }

  setWireframe(enabled: boolean): void {
    this.wireframe = enabled;
    for (const material of this.materials.values()) this.applyWireframe(material);
  }

  private applyWireframe(material: THREE.MeshStandardMaterial): void {
    const baseMap = material.userData.baseMap;
    const map = baseMap instanceof THREE.Texture ? baseMap : null;
    material.wireframe = this.wireframe;
    material.map = this.wireframe ? null : map;
    material.color.set(this.wireframe ? 0xe7d7c2 : 0xffffff);
    material.needsUpdate = true;
  }

  setPicking(enabled: boolean): void {
    this.picking = enabled;
    if (!enabled) this.clearPicks();
  }

  private pick(event: PointerEvent): void {
    const canvas = this.options.canvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    this.raycaster.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    const hits = this.raycaster.intersectObjects(this.content.children, false);
    const hit = hits.find((item) => item.object.name === "terrain-chunk");
    if (!hit) return;
    if (this.picks.length >= 2) this.clearPicks();
    const local = this.content.worldToLocal(hit.point.clone());
    this.picks.push(local);
    this.addPickMarker(local);
    this.emitMeasurement();
  }

  private addPickMarker(local: THREE.Vector3): void {
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(this.markerRadius, 14, 10),
      new THREE.MeshStandardMaterial({
        color: this.picks.length === 1 ? 0x8ec8ff : 0xffd27a,
        roughness: 0.4,
        metalness: 0,
      }),
    );
    marker.name = "pick-marker";
    marker.position.copy(local);
    this.content.add(marker);
    this.pickMarkers.push(marker);
  }

  private emitMeasurement(): void {
    const origin = this.options.origin;
    const first = this.picks[0];
    if (!first) {
      this.options.onMeasurement({ count: 0, reading: null, elevationA: null });
      return;
    }
    const elevationA = origin[2] + first.y;
    const second = this.picks[1];
    if (!second) {
      this.options.onMeasurement({ count: 1, reading: null, elevationA });
      return;
    }
    this.options.onMeasurement({
      count: 2,
      elevationA,
      reading: measurePoints(
        { x: first.x, y: first.y, z: first.z },
        { x: second.x, y: second.y, z: second.z },
        origin,
      ),
    });
  }

  private clearPicks(): void {
    for (const marker of this.pickMarkers) {
      marker.geometry.dispose();
      const material = marker.material;
      if (!Array.isArray(material)) material.dispose();
      this.content.remove(marker);
    }
    this.pickMarkers.length = 0;
    this.picks.length = 0;
    if (!this.disposed) this.options.onMeasurement({ count: 0, reading: null, elevationA: null });
  }

  private removeNorth(): void {
    if (!this.north) return;
    this.north.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const material = obj.material;
        if (!Array.isArray(material)) material.dispose();
      }
    });
    this.scene.remove(this.north);
    this.north = null;
  }

  private placeNorth(box: FrameBox): void {
    this.removeNorth();
    const marker = northArrow(box);
    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(marker.direction[0], marker.direction[1], marker.direction[2]),
      new THREE.Vector3(marker.origin[0], marker.origin[1], marker.origin[2]),
      marker.length,
      0xf0a35a,
      marker.length * 0.28,
      marker.length * 0.14,
    );
    arrow.name = "north-marker";
    this.scene.add(arrow);
    this.north = arrow;
  }

  private materialFor(imageIndex: number): THREE.MeshStandardMaterial {
    const existing = this.materials.get(imageIndex);
    if (existing) return existing;
    const bitmap = imageIndex >= 0 ? (this.bitmaps.get(imageIndex) ?? null) : null;
    let map: THREE.Texture | null = null;
    if (bitmap) {
      map = new THREE.Texture(bitmap);
      map.colorSpace = THREE.SRGBColorSpace;
      map.flipY = false;
      map.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      map.needsUpdate = true;
      this.textures.add(map);
    }
    const material = new THREE.MeshStandardMaterial({
      map: this.wireframe ? null : map,
      color: this.wireframe ? 0xe7d7c2 : map ? 0xffffff : 0xc4b29a,
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
      wireframe: this.wireframe,
    });
    material.userData.baseMap = map;
    this.materials.set(imageIndex, material);
    return material;
  }

  private addChunk(mesh: MeshPayload): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(mesh.position, 3));
    if (mesh.normal && mesh.normal.length === mesh.position.length) {
      geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.normal, 3));
    }
    if (mesh.uv && mesh.uv.length === (mesh.position.length / 3) * 2) {
      geometry.setAttribute("uv", new THREE.BufferAttribute(mesh.uv, 2));
    }
    const object = new THREE.Mesh(geometry, this.materialFor(mesh.imageIndex));
    object.name = "terrain-chunk";
    this.content.add(object);
    this.geometries.add(geometry);
    const shown = mesh.chunkIndex + 1;
    this.options.onProgress(mesh.chunkCount > 1 ? `Drawing the terrain… ${shown} / ${mesh.chunkCount}` : "Drawing the terrain…");
  }

  private frame(): void {
    if (this.disposed) return;
    const now = performance.now();
    if (!document.hidden && this.lastFrame > 0) {
      const gap = now - this.lastFrame;
      if (gap > this.maxStallMs) this.maxStallMs = gap;
    }
    this.lastFrame = now;
    const next = this.queue.shift();
    if (next) this.addChunk(next);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.reportStall();
    if (this.loadDone && this.framed && this.queue.length === 0 && !this.failed && this.vertices > 0) {
      this.finish();
    }
  }

  private finish(): void {
    if (this.failed || this.disposed) return;
    this.loadDone = false;
    const info: TerrainReady = {
      loadMs: performance.now() - this.started,
      maxStallMs: this.maxStallMs,
      vertices: this.vertices,
    };
    console.log(`m3-load-ms ${info.loadMs.toFixed(0)} stall-ms ${info.maxStallMs.toFixed(0)} vertices ${info.vertices}`);
    this.options.onProgress("Model ready");
    this.options.onReady(info);
  }

  private fail(message: string): void {
    if (this.failed || this.disposed) return;
    this.failed = true;
    this.queue.length = 0;
    console.error(`m3-viewer-error ${message}`);
    this.options.onError(message);
  }

  private sampleStall(): void {
    const now = performance.now();
    if (this.stallExpected > 0) {
      const lag = now - this.stallExpected;
      if (lag > this.maxStallMs) this.maxStallMs = lag;
    }
    this.stallExpected = now + 100;
  }

  private reportStall(): void {
    if (this.maxStallMs < this.reportedStall + 50) return;
    this.reportedStall = this.maxStallMs;
    this.options.onStall(this.maxStallMs);
  }

  private resize(): void {
    const canvas = this.options.canvas;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 2 || height < 2) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.lastBox) this.fit(this.lastBox);
  }
}
