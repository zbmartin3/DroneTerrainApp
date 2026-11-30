import path from "node:path";

/**
 * Shape of `runtime/jobs/<job_id>/metadata.json`.
 *
 * Required fields match CONTRACT.json `job_output.metadata_json.required_fields`
 * exactly. This module only types and validates that shape. It does not run
 * a job, write `metadata.json`, or normalize a mesh.
 *
 * `orthomosaic_path` uses JSON `null` when a job produces no orthomosaic
 * (M0 lock in ARCHITECTURE.md). An empty string is not a stand-in for null
 * and is rejected by {@link validateJobMetadata}. TypeScript `string | null`
 * does not reject `""` at compile time.
 */

/** Presets locked in CONTRACT.json `nodeodm.presets`. No other value is valid. */
export const JOB_PRESETS = ["fast_preview", "high_detail"] as const;

export type JobPreset = (typeof JOB_PRESETS)[number];

/**
 * Required keys of a metadata document, in contract order.
 * Validators reject both missing keys and any key not in this list.
 */
export const JOB_METADATA_FIELDS = [
  "job_id",
  "source_dir",
  "preset",
  "crs",
  "origin_offset_xyz",
  "bounds_meters",
  "gsd_cm",
  "processing_seconds",
  "model_path",
  "orthomosaic_path",
] as const;

export type JobMetadataField = (typeof JOB_METADATA_FIELDS)[number];

/**
 * Axis-aligned bounds of the centered mesh, in meters.
 *
 * The mesh has already been translated by `origin_offset_xyz` so its local
 * origin is [0, 0, 0]. These corners are in that local frame, not in the
 * CRS named by `crs`.
 *
 * - `min_xyz`: lower corner `[x, y, z]` in meters. Component `i` is the
 *   minimum coordinate of the mesh along local axis `i`.
 * - `max_xyz`: upper corner `[x, y, z]` in meters. Component `i` is the
 *   maximum coordinate of the mesh along local axis `i`.
 *
 * Each axis satisfies `min_xyz[i] <= max_xyz[i]`. Equal components are a
 * zero-thickness bound on that axis, which is still an axis-aligned box.
 */
export interface BoundsMeters {
  readonly min_xyz: readonly [number, number, number];
  readonly max_xyz: readonly [number, number, number];
}

/**
 * Valid `metadata.json` document.
 *
 * Absolute paths are host paths (POSIX: they begin with `/`). This checker
 * does not touch the filesystem.
 */
export interface JobMetadata {
  /** Identifier of the job that produced this document. */
  readonly job_id: string;
  /** Absolute path of the input image folder. */
  readonly source_dir: string;
  /** Reconstruction preset. Only `fast_preview` or `high_detail`. */
  readonly preset: JobPreset;
  /** CRS of the reconstruction before local centering. */
  readonly crs: string;
  /**
   * World/CRS translation applied to center the mesh at [0, 0, 0].
   * Exactly three finite numbers, `[x, y, z]`.
   */
  readonly origin_offset_xyz: readonly [number, number, number];
  /** Axis-aligned bounds of the centered mesh, in meters. See {@link BoundsMeters}. */
  readonly bounds_meters: BoundsMeters;
  /** Ground sample distance in centimeters. Finite and greater than 0. */
  readonly gsd_cm: number;
  /** Wall-clock processing time in seconds. Finite and greater than or equal to 0. */
  readonly processing_seconds: number;
  /** Absolute path to `model.glb`. */
  readonly model_path: string;
  /**
   * Absolute path to `orthomosaic.tif` when one was produced.
   *
   * JSON `null` when no orthomosaic was produced. Empty string is invalid:
   * `""` must not be used in place of `null`.
   */
  readonly orthomosaic_path: string | null;
}

export interface MetadataFieldError {
  readonly field: string;
  readonly message: string;
}

export type MetadataValidationResult =
  | { readonly ok: true; readonly value: JobMetadata }
  | { readonly ok: false; readonly errors: readonly MetadataFieldError[] };

const BOUNDS_FIELDS = ["min_xyz", "max_xyz"] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isJobPreset(value: unknown): value is JobPreset {
  return value === "fast_preview" || value === "high_detail";
}

function readNonEmptyString(
  value: unknown,
  field: string,
  errors: MetadataFieldError[],
): string | undefined {
  if (typeof value !== "string") {
    errors.push({ field, message: "must be a string" });
    return undefined;
  }
  if (value.includes("\0")) {
    errors.push({ field, message: "must not contain a null character" });
    return undefined;
  }
  if (value.trim() === "") {
    errors.push({ field, message: "must be a non-empty string" });
    return undefined;
  }
  return value;
}

function readAbsolutePath(
  value: unknown,
  field: string,
  errors: MetadataFieldError[],
  basename: string | undefined,
): string | undefined {
  if (typeof value !== "string") {
    errors.push({ field, message: "must be a string" });
    return undefined;
  }
  if (value.includes("\0")) {
    errors.push({ field, message: "must not contain a null character" });
    return undefined;
  }
  // Distinct from a missing value. Callers that allow JSON null check null
  // before this helper. "" is never a valid absolute path.
  if (value === "") {
    errors.push({
      field,
      message: "must be a non-empty absolute path; empty string is invalid",
    });
    return undefined;
  }
  if (!path.posix.isAbsolute(value)) {
    errors.push({ field, message: "must be an absolute path" });
    return undefined;
  }
  if (basename !== undefined && path.posix.basename(value) !== basename) {
    errors.push({ field, message: `file name must be ${basename}` });
    return undefined;
  }
  return value;
}

function readVec3(
  value: unknown,
  field: string,
  errors: MetadataFieldError[],
): readonly [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length !== 3) {
    errors.push({
      field,
      message: "must be an array of exactly 3 finite numbers",
    });
    return undefined;
  }

  const components: [number, number, number] = [0, 0, 0];
  let valid = true;
  for (let index = 0; index < 3; index += 1) {
    const component: unknown = value[index];
    if (typeof component !== "number" || !Number.isFinite(component)) {
      errors.push({
        field,
        message: `element ${index} must be a finite number`,
      });
      valid = false;
      continue;
    }
    components[index] = component;
  }
  return valid ? components : undefined;
}

function readBounds(
  value: unknown,
  errors: MetadataFieldError[],
): BoundsMeters | undefined {
  if (!isPlainObject(value)) {
    errors.push({
      field: "bounds_meters",
      message: "must be an object with min_xyz and max_xyz",
    });
    return undefined;
  }

  for (const key of Object.keys(value)) {
    if (!BOUNDS_FIELDS.includes(key as (typeof BOUNDS_FIELDS)[number])) {
      errors.push({
        field: "bounds_meters",
        message: `unknown field ${key}`,
      });
    }
  }

  const minXyz = readVec3(value.min_xyz, "bounds_meters.min_xyz", errors);
  const maxXyz = readVec3(value.max_xyz, "bounds_meters.max_xyz", errors);
  if (minXyz === undefined || maxXyz === undefined) {
    return undefined;
  }

  let ordered = true;
  for (let index = 0; index < 3; index += 1) {
    if (minXyz[index] > maxXyz[index]) {
      errors.push({
        field: "bounds_meters",
        message: `min_xyz[${index}] must be less than or equal to max_xyz[${index}]`,
      });
      ordered = false;
    }
  }
  if (!ordered) {
    return undefined;
  }

  return { min_xyz: minXyz, max_xyz: maxXyz };
}

function readOrthomosaicPath(
  value: unknown,
  errors: MetadataFieldError[],
): string | null | undefined {
  // M0 lock: absence of an orthomosaic is JSON null, never "".
  if (value === null) {
    return null;
  }
  if (value === "") {
    errors.push({
      field: "orthomosaic_path",
      message:
        "must be an absolute path to orthomosaic.tif, or JSON null when no orthomosaic was produced; empty string is invalid",
    });
    return undefined;
  }
  return readAbsolutePath(value, "orthomosaic_path", errors, "orthomosaic.tif");
}

/**
 * Validate an unknown value against the metadata.json shape.
 *
 * Rejects empty strings for every path, including `orthomosaic_path`.
 * `orthomosaic_path: null` is the only non-path value accepted for that
 * field. Does not read or write files.
 */
export function validateJobMetadata(input: unknown): MetadataValidationResult {
  if (!isPlainObject(input)) {
    return {
      ok: false,
      errors: [{ field: "(root)", message: "must be a JSON object" }],
    };
  }

  const errors: MetadataFieldError[] = [];
  for (const key of Object.keys(input)) {
    if (!JOB_METADATA_FIELDS.includes(key as JobMetadataField)) {
      errors.push({ field: key, message: "is not a metadata.json field" });
    }
  }
  for (const field of JOB_METADATA_FIELDS) {
    if (!Object.hasOwn(input, field)) {
      errors.push({ field, message: "is required" });
    }
  }

  const has = (field: JobMetadataField): boolean => Object.hasOwn(input, field);

  const jobId = has("job_id") ? readNonEmptyString(input.job_id, "job_id", errors) : undefined;
  const sourceDir = has("source_dir")
    ? readAbsolutePath(input.source_dir, "source_dir", errors, undefined)
    : undefined;
  let preset: JobPreset | undefined;
  if (has("preset")) {
    if (!isJobPreset(input.preset)) {
      errors.push({
        field: "preset",
        message: 'must be "fast_preview" or "high_detail"',
      });
    } else {
      preset = input.preset;
    }
  }
  const crs = has("crs") ? readNonEmptyString(input.crs, "crs", errors) : undefined;
  const originOffset = has("origin_offset_xyz")
    ? readVec3(input.origin_offset_xyz, "origin_offset_xyz", errors)
    : undefined;
  const bounds = has("bounds_meters") ? readBounds(input.bounds_meters, errors) : undefined;

  let gsdCm: number | undefined;
  if (has("gsd_cm")) {
    if (typeof input.gsd_cm !== "number" || !Number.isFinite(input.gsd_cm) || !(input.gsd_cm > 0)) {
      errors.push({
        field: "gsd_cm",
        message: "must be a finite number of centimeters greater than 0",
      });
    } else {
      gsdCm = input.gsd_cm;
    }
  }

  let processingSeconds: number | undefined;
  if (has("processing_seconds")) {
    if (
      typeof input.processing_seconds !== "number" ||
      !Number.isFinite(input.processing_seconds) ||
      input.processing_seconds < 0
    ) {
      errors.push({
        field: "processing_seconds",
        message: "must be a finite number of seconds greater than or equal to 0",
      });
    } else {
      processingSeconds = input.processing_seconds;
    }
  }

  const modelPath = has("model_path")
    ? readAbsolutePath(input.model_path, "model_path", errors, "model.glb")
    : undefined;
  const orthomosaicPath = has("orthomosaic_path")
    ? readOrthomosaicPath(input.orthomosaic_path, errors)
    : undefined;

  if (
    errors.length > 0 ||
    jobId === undefined ||
    sourceDir === undefined ||
    preset === undefined ||
    crs === undefined ||
    originOffset === undefined ||
    bounds === undefined ||
    gsdCm === undefined ||
    processingSeconds === undefined ||
    modelPath === undefined ||
    orthomosaicPath === undefined
  ) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      job_id: jobId,
      source_dir: sourceDir,
      preset,
      crs,
      origin_offset_xyz: originOffset,
      bounds_meters: bounds,
      gsd_cm: gsdCm,
      processing_seconds: processingSeconds,
      model_path: modelPath,
      orthomosaic_path: orthomosaicPath,
    },
  };
}

/** Type guard. `orthomosaic_path: ""` returns false. */
export function isJobMetadata(input: unknown): input is JobMetadata {
  return validateJobMetadata(input).ok;
}
