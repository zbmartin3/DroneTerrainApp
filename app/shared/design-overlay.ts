import { isJobId } from "./job-id.ts";

/** Overlay file stored beside a job. The measured model is never rewritten. */
export const DESIGN_OVERLAY_FILENAME = "design-overlay.json";

export const DESIGN_OVERLAY_VERSION = 1;

export const DESIGN_KINDS = ["firepit", "plant", "roof"] as const;

/** True-scale firepit outer diameter at scale 1, in meters. */
export const FIREPIT_DIAMETER_M = 1.36;
export const FIREPIT_RADIUS_M = FIREPIT_DIAMETER_M / 2;
/** Plant canopy radius at scale 1. Seating uses the smaller root footprint. */
export const PLANT_CANOPY_RADIUS_M = 0.85;
export const PLANT_FOOTPRINT_RADIUS_M = 0.38;
/** Open pavilion at scale 1. */
export const ROOF_WIDTH_M = 3.6;
export const ROOF_DEPTH_M = 2.8;
export const ROOF_HEIGHT_M = 2.55;

export type DesignKind = (typeof DESIGN_KINDS)[number];

export const MAX_DESIGN_OBJECTS = 64;
export const MIN_DESIGN_SCALE = 0.25;
export const MAX_DESIGN_SCALE = 8;

const KIND_SET = new Set<string>(DESIGN_KINDS);
const OBJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface DesignObject {
  readonly id: string;
  readonly kind: DesignKind;
  /** Local terrain frame, unexaggerated meters. +X east, +Y up, +Z south. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Yaw in radians, around local +Y. */
  readonly rotation_y: number;
  readonly scale: number;
}

export interface DesignOverlay {
  readonly version: typeof DESIGN_OVERLAY_VERSION;
  readonly job_id: string;
  readonly objects: readonly DesignObject[];
}

export type OverlayValidation =
  | { readonly ok: true; readonly value: DesignOverlay }
  | { readonly ok: false; readonly message: string };

export function emptyDesignOverlay(jobId: string): DesignOverlay {
  return { version: DESIGN_OVERLAY_VERSION, job_id: jobId, objects: [] };
}

export function isDesignKind(value: unknown): value is DesignKind {
  return typeof value === "string" && KIND_SET.has(value);
}

export function isDesignObjectId(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_PATTERN.test(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readObject(value: unknown, index: number): DesignObject | string {
  if (typeof value !== "object" || value === null) {
    return `Design object ${index} is not an object.`;
  }
  const record = value as Record<string, unknown>;
  if (!isDesignObjectId(record.id)) return `Design object ${index} has an invalid id.`;
  if (!isDesignKind(record.kind)) return `Design object ${index} has an unknown kind.`;
  if (!finiteNumber(record.x) || !finiteNumber(record.y) || !finiteNumber(record.z)) {
    return `Design object ${index} has an invalid position.`;
  }
  if (!finiteNumber(record.rotation_y)) return `Design object ${index} has an invalid rotation.`;
  if (!finiteNumber(record.scale) || record.scale < MIN_DESIGN_SCALE || record.scale > MAX_DESIGN_SCALE) {
    return `Design object ${index} has an invalid scale.`;
  }
  return {
    id: record.id,
    kind: record.kind,
    x: record.x,
    y: record.y,
    z: record.z,
    rotation_y: record.rotation_y,
    scale: record.scale,
  };
}

/**
 * Accept only the overlay schema. Extra keys are ignored. A mismatched job id
 * is rejected so one job cannot load another job's overlay.
 */
export function validateDesignOverlay(value: unknown, expectedJobId: string): OverlayValidation {
  if (!isJobId(expectedJobId)) return { ok: false, message: "Choose a saved model." };
  if (typeof value !== "object" || value === null) {
    return { ok: false, message: "The design overlay is not valid." };
  }
  const record = value as Record<string, unknown>;
  if (record.version !== DESIGN_OVERLAY_VERSION) {
    return { ok: false, message: "The design overlay version is not supported." };
  }
  if (typeof record.job_id !== "string" || record.job_id !== expectedJobId || !isJobId(record.job_id)) {
    return { ok: false, message: "The design overlay does not match this saved model." };
  }
  if (!Array.isArray(record.objects)) {
    return { ok: false, message: "The design overlay is missing its object list." };
  }
  if (record.objects.length > MAX_DESIGN_OBJECTS) {
    return { ok: false, message: "The design overlay has too many objects." };
  }
  const objects: DesignObject[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < record.objects.length; index += 1) {
    const parsed = readObject(record.objects[index], index);
    if (typeof parsed === "string") return { ok: false, message: parsed };
    if (seen.has(parsed.id)) return { ok: false, message: "The design overlay repeats an object id." };
    seen.add(parsed.id);
    objects.push(parsed);
  }
  return {
    ok: true,
    value: { version: DESIGN_OVERLAY_VERSION, job_id: expectedJobId, objects },
  };
}

export function serializeDesignOverlay(overlay: DesignOverlay): string {
  return `${JSON.stringify(overlay, null, 2)}\n`;
}

export function clampDesignScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_DESIGN_SCALE, Math.max(MIN_DESIGN_SCALE, value));
}

export function wrapRotation(radians: number): number {
  if (!Number.isFinite(radians)) return 0;
  const tau = Math.PI * 2;
  let wrapped = radians % tau;
  if (wrapped > Math.PI) wrapped -= tau;
  if (wrapped < -Math.PI) wrapped += tau;
  return wrapped;
}
