import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { sampleGroundNear, seatOnGround, type GroundSeat } from "../../shared/design-ground.ts";
import {
  MAX_DESIGN_OBJECTS,
  clampDesignScale,
  wrapRotation,
  type DesignKind,
  type DesignObject,
} from "../../shared/design-overlay.ts";
import { cameraFit, exaggeratedBox, frameBox, northArrow, type FrameBox, type RobustExtent } from "../../shared/frame.ts";
import { measurePoints, type Measurement } from "../../shared/measure.ts";
import type { BoundsMeters } from "../../shared/types.ts";
import {
  DESIGN_OBJECT_NAME,
  applyDesignTransform,
  createDesignObject,
  disposeDesignObject,
  flickerDesignFlames,
  seatRoofPosts,
  setDesignMarkersVisible,
  setDesignSelected,
} from "./design-layer.ts";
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

export interface DesignUpdate {
  readonly objects: readonly DesignObject[];
  readonly selectedId: string | null;
  readonly placeKind: DesignKind | null;
  readonly inspecting: boolean;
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
  readonly onDesign: (update: DesignUpdate) => void;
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
  /** Overlay sits beside the terrain group so measurement and framing ignore it. */
  private readonly overlay = new THREE.Group();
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
  private readonly designRecords = new Map<string, DesignObject>();
  private readonly designNodes = new Map<string, THREE.Group>();
  private selectedId: string | null = null;
  private placeKind: DesignKind | null = null;
  private draggingId: string | null = null;
  private inspecting = false;
  private siteCamera: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private readonly onPointerDown = (event: PointerEvent): void => {
    this.pointerDown = { x: event.clientX, y: event.clientY };
    if (this.picking || event.button !== 0) return;
    const hitId = this.designHit(event);
    if (hitId === null) return;
    this.selectDesign(hitId);
    this.draggingId = hitId;
    this.controls.enabled = false;
    this.options.canvas.setPointerCapture(event.pointerId);
  };
  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.draggingId === null) return;
    const ground = this.terrainLocal(event);
    if (!ground) return;
    this.moveDesign(this.draggingId, ground.x, ground.z, ground.y);
  };
  private readonly onPointerUp = (event: PointerEvent): void => {
    const down = this.pointerDown;
    this.pointerDown = null;
    if (this.draggingId !== null) {
      this.draggingId = null;
      this.controls.enabled = true;
      try {
        this.options.canvas.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may already have been released.
      }
      this.emitDesign();
      return;
    }
    if (down === null) return;
    const dx = event.clientX - down.x;
    const dy = event.clientY - down.y;
    if (dx * dx + dy * dy > 16) return;
    if (this.picking) {
      this.pick(event);
      return;
    }
    if (this.placeKind !== null) {
      this.placeAt(event);
      return;
    }
    const hitId = this.designHit(event);
    this.selectDesign(hitId);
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
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.content.name = "terrain";
    this.content.scale.set(1, 1, 1);
    this.scene.add(this.content);
    this.overlay.name = "design-overlay";
    this.overlay.scale.set(1, 1, 1);
    this.scene.add(this.overlay);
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
    canvas.addEventListener("pointerdown", this.onPointerDown, true);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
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
    this.options.canvas.removeEventListener("pointerdown", this.onPointerDown, true);
    this.options.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.options.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.options.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.clearPicks();
    this.clearDesign();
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
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 420;
    sun.shadow.camera.left = -90;
    sun.shadow.camera.right = 90;
    sun.shadow.camera.top = 90;
    sun.shadow.camera.bottom = -90;
    sun.shadow.bias = -0.0008;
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
    // Same Y-only scale as the terrain so placed objects stay on the displayed surface.
    this.overlay.scale.set(1, this.exaggeration, 1);
    this.overlay.updateMatrixWorld(true);
    if (this.inspecting) this.inspectSelected();
    else if (this.lastBox) this.fit(this.lastBox);
  }

  private fit(box: FrameBox): void {
    const scaled = exaggeratedBox(box, this.exaggeration);
    const fit = cameraFit(scaled, {
      fovDeg: this.camera.fov,
      aspect: this.camera.aspect > 0 ? this.camera.aspect : 1,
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
    if (enabled) {
      this.placeKind = null;
      this.draggingId = null;
      this.controls.enabled = true;
    }
    if (!enabled) this.clearPicks();
    this.emitDesign();
  }

  setPlaceKind(kind: DesignKind | null): void {
    this.placeKind = kind;
    if (kind !== null) this.picking = false;
    this.emitDesign();
  }

  setDesignOverlay(objects: readonly DesignObject[]): void {
    this.clearDesign();
    for (const record of objects) this.addDesignNode(this.grounded(record));
    this.selectedId = null;
    this.emitDesign();
  }

  designObjects(): DesignObject[] {
    return [...this.designRecords.values()];
  }

  rotateSelected(delta: number): void {
    const current = this.selectedRecord();
    if (!current) return;
    this.replaceRecord({ ...current, rotation_y: wrapRotation(current.rotation_y + delta) });
  }

  scaleSelected(factor: number): void {
    const current = this.selectedRecord();
    if (!current) return;
    this.replaceRecord({ ...current, scale: clampDesignScale(current.scale * factor) });
  }

  removeSelected(): void {
    if (this.selectedId === null) return;
    this.removeDesign(this.selectedId);
    this.selectedId = null;
    if (this.inspecting) this.restoreSiteView();
    else this.emitDesign();
  }

  private pointerNdc(event: PointerEvent): THREE.Vector2 | null {
    const canvas = this.options.canvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    return new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  private terrainChunks(): THREE.Object3D[] {
    return this.content.children.filter((child) => child.name === "terrain-chunk");
  }

  private terrainLocal(event: PointerEvent): THREE.Vector3 | null {
    const ndc = this.pointerNdc(event);
    if (!ndc) return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.terrainChunks(), false);
    const hit = hits[0];
    if (!hit) return null;
    return this.content.worldToLocal(hit.point.clone());
  }

  /** Raycast straight down onto the terrain mesh in the unexaggerated local frame. */
  private groundY(x: number, z: number): number | null {
    this.content.updateMatrixWorld(true);
    const origin = this.content.localToWorld(new THREE.Vector3(x, 500, z));
    this.raycaster.set(origin, new THREE.Vector3(0, -1, 0));
    const hits = this.raycaster.intersectObjects(this.terrainChunks(), false);
    const hit = hits[0];
    if (!hit) return null;
    return this.content.worldToLocal(hit.point.clone()).y;
  }

  private seatRecord(record: DesignObject): GroundSeat | null {
    return seatOnGround(record.x, record.z, record.kind, record.scale, record.rotation_y, (x, z) => this.groundY(x, z));
  }

  private grounded(record: DesignObject): DesignObject {
    const seat = this.seatRecord(record);
    if (seat === null) {
      const y = this.groundY(record.x, record.z);
      if (y === null) return record;
      return { ...record, y };
    }
    return { ...record, y: seat.y };
  }

  private designHit(event: PointerEvent): string | null {
    const ndc = this.pointerNdc(event);
    if (!ndc) return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.overlay.children, true);
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object;
      while (node) {
        if (node.name === DESIGN_OBJECT_NAME && typeof node.userData.designId === "string") {
          return node.userData.designId;
        }
        node = node.parent;
      }
    }
    return null;
  }

  private selectedRecord(): DesignObject | null {
    if (this.selectedId === null) return null;
    return this.designRecords.get(this.selectedId) ?? null;
  }

  private emitDesign(): void {
    if (this.disposed) return;
    this.options.onDesign({
      objects: this.designObjects(),
      selectedId: this.selectedId,
      placeKind: this.placeKind,
      inspecting: this.inspecting,
    });
  }

  inspectSelected(): void {
    const record = this.selectedRecord();
    if (!record) return;
    if (!this.inspecting) {
      this.siteCamera = {
        position: this.camera.position.clone(),
        target: this.controls.target.clone(),
      };
    }
    this.inspecting = true;
    this.overlay.updateMatrixWorld(true);
    const lift = record.kind === "roof" ? 1.35 : record.kind === "plant" ? 1.35 : 0.28;
    const target = this.overlay.localToWorld(new THREE.Vector3(record.x, record.y + lift * record.scale, record.z));
    const dist = (record.kind === "roof" ? 6.4 : record.kind === "plant" ? 3.15 : 1.72) * record.scale;
    const offset = new THREE.Vector3(
      record.kind === "firepit" ? 0.78 : 0.72,
      record.kind === "firepit" ? 0.42 : 0.5,
      record.kind === "firepit" ? 0.86 : 0.8,
    )
      .normalize()
      .multiplyScalar(dist);
    setDesignMarkersVisible(this.overlay, false);
    this.camera.near = 0.05;
    this.camera.position.set(target.x + offset.x, target.y + offset.y, target.z + offset.z);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(target);
    this.controls.update();
    this.emitDesign();
  }

  restoreSiteView(): void {
    if (this.siteCamera) {
      this.camera.position.copy(this.siteCamera.position);
      this.controls.target.copy(this.siteCamera.target);
      this.controls.update();
    } else if (this.lastBox) {
      this.fit(this.lastBox);
    }
    this.inspecting = false;
    this.siteCamera = null;
    setDesignMarkersVisible(this.overlay, true);
    this.emitDesign();
  }

  private addDesignNode(record: DesignObject): void {
    const node = createDesignObject(record);
    const seated = this.grounded(record);
    applyDesignTransform(node, seated, this.seatRecord(seated) ?? undefined);
    this.overlay.add(node);
    if (seated.kind === "roof") {
      seatRoofPosts(node, this.overlay, (x, z) => sampleGroundNear(x, z, (sx, sz) => this.groundY(sx, sz)));
    }
    this.designRecords.set(seated.id, seated);
    this.designNodes.set(seated.id, node);
  }

  private applySeated(record: DesignObject): void {
    const node = this.designNodes.get(record.id);
    if (!node) return;
    applyDesignTransform(node, record, this.seatRecord(record) ?? undefined);
    if (record.kind === "roof") {
      seatRoofPosts(node, this.overlay, (x, z) => sampleGroundNear(x, z, (sx, sz) => this.groundY(sx, sz)));
    }
    setDesignSelected(node, record.id === this.selectedId);
  }

  private replaceRecord(record: DesignObject): void {
    const node = this.designNodes.get(record.id);
    if (!node) return;
    const seated = this.grounded(record);
    this.designRecords.set(seated.id, seated);
    this.applySeated(seated);
    this.emitDesign();
  }

  private moveDesign(id: string, x: number, z: number, y: number): void {
    const current = this.designRecords.get(id);
    if (!current) return;
    const next = this.grounded({ ...current, x, y, z });
    this.designRecords.set(id, next);
    this.applySeated(next);
  }

  private selectDesign(id: string | null): void {
    if (this.selectedId !== null) {
      const previous = this.designNodes.get(this.selectedId);
      if (previous) setDesignSelected(previous, false);
    }
    this.selectedId = id;
    if (id !== null) {
      const node = this.designNodes.get(id);
      if (node) setDesignSelected(node, true);
    }
    this.emitDesign();
  }

  private placeAt(event: PointerEvent): void {
    if (this.placeKind === null) return;
    if (this.designRecords.size >= MAX_DESIGN_OBJECTS) return;
    const ground = this.terrainLocal(event);
    if (!ground) return;
    const y = this.groundY(ground.x, ground.z) ?? ground.y;
    const record: DesignObject = this.grounded({
      id: crypto.randomUUID(),
      kind: this.placeKind,
      x: ground.x,
      y,
      z: ground.z,
      rotation_y: 0,
      scale: 1,
    });
    this.addDesignNode(record);
    this.placeKind = null;
    this.selectDesign(record.id);
  }

  private removeDesign(id: string): void {
    const node = this.designNodes.get(id);
    if (node) {
      disposeDesignObject(node);
      this.overlay.remove(node);
    }
    this.designNodes.delete(id);
    this.designRecords.delete(id);
  }

  private clearDesign(): void {
    for (const id of [...this.designNodes.keys()]) this.removeDesign(id);
    this.selectedId = null;
    this.draggingId = null;
    this.placeKind = null;
    this.inspecting = false;
    this.siteCamera = null;
    this.controls.enabled = true;
  }

  private snapDesignToGround(): void {
    for (const record of [...this.designRecords.values()]) {
      const next = this.grounded(record);
      this.designRecords.set(next.id, next);
      this.applySeated(next);
    }
    this.emitDesign();
  }

  private pick(event: PointerEvent): void {
    const local = this.terrainLocal(event);
    if (!local) return;
    if (this.picks.length >= 2) this.clearPicks();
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
    object.receiveShadow = true;
    object.castShadow = false;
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
    flickerDesignFlames(this.overlay, now);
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
    this.snapDesignToGround();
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
    if (this.inspecting) this.inspectSelected();
    else if (this.lastBox) this.fit(this.lastBox);
  }
}
