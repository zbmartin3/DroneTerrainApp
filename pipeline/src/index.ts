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
