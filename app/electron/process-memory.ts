export interface ProcessMemory {
  readonly type: string;
  readonly workingSetKb: number;
}

function sum(metrics: readonly ProcessMemory[], take: (type: string) => boolean): number {
  let total = 0;
  for (const metric of metrics) {
    if (!take(metric.type)) continue;
    if (!Number.isFinite(metric.workingSetKb) || metric.workingSetKb < 0) continue;
    total += metric.workingSetKb;
  }
  return Math.round(total);
}

/** One line for a high_detail view. workingSetKb comes from app.getAppMetrics. */
export function memoryLogLine(preset: string, metrics: readonly ProcessMemory[]): string {
  const renderer = sum(metrics, (type) => type === "Tab" || type === "Renderer");
  const gpu = sum(metrics, (type) => type === "GPU");
  return `m4-memory preset=${preset} renderer_kb=${renderer} gpu_kb=${gpu}`;
}
