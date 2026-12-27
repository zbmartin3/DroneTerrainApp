export const PIPELINE_MILESTONE = "m1" as const;

export type {
  BoundsMeters,
  JobMetadata,
  JobMetadataField,
  JobPreset,
  MetadataFieldError,
  MetadataValidationResult,
} from "./metadata.ts";

export {
  JOB_METADATA_FIELDS,
  JOB_PRESETS,
  isJobMetadata,
  validateJobMetadata,
} from "./metadata.ts";

export {
  ComposeError,
  DockerContextError,
  DockerSocketError,
  HealthCheckError,
  ImagePullError,
  CancelRefusedError,
  JobError,
  NodeOdmError,
  OrbStackError,
  PipelineError,
  PreflightBlockedError,
  PreflightError,
  ZeroCopyError,
} from "./errors.ts";

export {
  downNodeOdm,
  downNodeOdmIfSafe,
  ensureNodeOdm,
  ensureOrbStack,
  fetchNodeOdmInfo,
  restartNodeOdm,
  stopNodeOdm,
  waitForNodeOdmHealthy,
} from "./lifecycle.ts";

export { NodeOdmClient, TASK_STATUS } from "./nodeodm.ts";
export type { HttpExchange, OdmOption, TaskInfo } from "./nodeodm.ts";

export { assertSubmittable, inspectFolder, runPreflight, writePreflight } from "./preflight.ts";
export type { BoundingBoxWgs84, FootprintPoint, PreflightReport } from "./preflight.ts";

export { ingestZeroCopy, listJpegNames } from "./zero-copy.ts";
export type { IngestResult, SymlinkRecord } from "./zero-copy.ts";

export { cancelJob, runJob } from "./job.ts";
export type { JobRunResult } from "./job.ts";
export { PRESETS, presetOptions } from "./presets.ts";
export type { PresetDefinition } from "./presets.ts";
export { CENTER_TOLERANCE_M } from "./glb.ts";
export type { MeshStats } from "./glb.ts";
