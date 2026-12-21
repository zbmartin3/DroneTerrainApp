import type { DesignOverlay } from "./design-overlay.ts";

export const JOB_PRESETS = ["fast_preview", "high_detail"] as const;

export type JobPreset = (typeof JOB_PRESETS)[number];

export type Phase =
  | "checking_orbstack"
  | "orbstack_missing"
  | "starting_orbstack"
  | "starting_container"
  | "ready"
  | "running"
  | "canceling"
  | "canceled"
  | "failed"
  | "complete";

export interface BoundingBoxWgs84 {
  min_lat: number;
  min_lon: number;
  max_lat: number;
  max_lon: number;
}

export interface FootprintPoint {
  file: string;
  lat: number;
  lon: number;
}

export interface PreflightView {
  source_dir: string;
  image_count: number;
  valid_gps_count: number;
  bounding_box_wgs84: BoundingBoxWgs84;
  footprint_points: FootprintPoint[];
  estimated_overlap_pct: number;
  warnings: string[];
  pass: boolean;
}

export interface Progress {
  stage: string;
  percent: number;
}

export interface BoundsMeters {
  min_xyz: [number, number, number];
  max_xyz: [number, number, number];
}

export interface JobSummary {
  job_id: string;
  model_path: string;
  bounds_meters: BoundsMeters;
  gsd_cm: number;
  processing_seconds: number;
  preset: JobPreset;
}

export const SAVED_JOB_STATUSES = ["complete", "canceled", "failed", "incomplete"] as const;

export type SavedJobStatus = (typeof SAVED_JOB_STATUSES)[number];

export interface SavedJob {
  job_id: string;
  preset: JobPreset;
  status: SavedJobStatus;
  /** metadata.json modification time, ISO 8601. */
  date: string;
  processing_seconds: number;
  /** From the job's preflight.json. metadata.json has no image_count field. */
  image_count: number | null;
  gsd_cm: number;
  byte_size: number;
  has_orthomosaic: boolean;
  modified_ms: number;
}

export interface ViewerJob {
  job_id: string;
  preset: JobPreset;
  crs: string;
  origin_offset_xyz: [number, number, number];
  bounds_meters: BoundsMeters;
  gsd_cm: number;
  processing_seconds: number;
  byte_size: number;
  has_orthomosaic: boolean;
}

export interface PlainError {
  code: string;
  title: string;
  detail: string;
}

export interface AppSnapshot {
  phase: Phase;
  sourceDir: string | null;
  preset: JobPreset;
  preflight: PreflightView | null;
  blockReason: string | null;
  progress: Progress | null;
  jobId: string | null;
  error: PlainError | null;
  summary: JobSummary | null;
  statusLine: string;
  pickerEnabled: boolean;
  presetEnabled: boolean;
  startEnabled: boolean;
  cancelEnabled: boolean;
  retryEnabled: boolean;
}

export interface DroneTerrainApi {
  getState: () => Promise<AppSnapshot>;
  onState: (listener: (snapshot: AppSnapshot) => void) => () => void;
  pickFolder: () => Promise<{ ok: true } | { ok: false; message: string }>;
  setPreset: (preset: JobPreset) => Promise<{ ok: true } | { ok: false; message: string }>;
  startJob: () => Promise<{ ok: true } | { ok: false; message: string }>;
  cancelJob: () => Promise<{ ok: true } | { ok: false; message: string }>;
  retry: () => Promise<{ ok: true } | { ok: false; message: string }>;
  listJobs: () => Promise<{ ok: true; jobs: SavedJob[] } | { ok: false; message: string }>;
  readJob: (jobId: string) => Promise<{ ok: true; job: ViewerJob } | { ok: false; message: string }>;
  deleteJob: (jobId: string) => Promise<{ ok: true; message: string } | { ok: false; message: string }>;
  exportJob: (jobId: string) => Promise<{ ok: true; message: string } | { ok: false; message: string }>;
  engineStatus: () => Promise<{ ok: true; label: string } | { ok: false; message: string }>;
  logViewerMemory: (preset: JobPreset) => Promise<{ ok: true } | { ok: false; message: string }>;
  loadDesignOverlay: (
    jobId: string,
  ) => Promise<{ ok: true; overlay: DesignOverlay; warning: string | null } | { ok: false; message: string }>;
  saveDesignOverlay: (
    jobId: string,
    overlay: DesignOverlay,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
}
