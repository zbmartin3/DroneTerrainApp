export const PIPELINE_MILESTONE = "m0" as const;

export interface PipelinePlaceholder {
  readonly milestone: typeof PIPELINE_MILESTONE;
  readonly implemented: false;
}

export function createPipelinePlaceholder(): PipelinePlaceholder {
  return {
    milestone: PIPELINE_MILESTONE,
    implemented: false,
  };
}

export type {
  BoundsMeters,
  JobMetadata,
  JobMetadataField,
  JobPreset,
  MetadataFieldError,
  MetadataValidationResult,
} from "./metadata.js";

export {
  JOB_METADATA_FIELDS,
  JOB_PRESETS,
  isJobMetadata,
  validateJobMetadata,
} from "./metadata.js";
