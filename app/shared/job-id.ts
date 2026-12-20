/**
 * Job directory names written by the pipeline are lowercase UUIDs.
 * The pattern is case-sensitive so an uppercase alias cannot name the same folder.
 */
export const JOB_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isJobId(value: string): boolean {
  return JOB_ID_PATTERN.test(value);
}

/** Custom-protocol URL for one job's model. The renderer never sends a filesystem path. */
export function terrainModelUrl(jobId: string): string {
  return `terrain://jobs/${jobId}/model.glb`;
}
