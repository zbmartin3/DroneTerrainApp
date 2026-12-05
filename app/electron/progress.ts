export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** NodeODM status codes are mapped here. Preset option names stay in the pipeline. */
export function stageForTask(statusCode: number): string {
  if (statusCode === 10) return "Queued";
  if (statusCode === 20) return "Processing photos";
  if (statusCode === 40) return "Finishing";
  if (statusCode === 50) return "Canceling";
  return "Working";
}
