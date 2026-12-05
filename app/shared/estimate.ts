import type { JobPreset } from "./types.ts";

/** M1 timing on this Mac: fast preview about 1 minute and high detail about 3 minutes for 20 photos. */
const MINUTES_FOR_TWENTY: Record<JobPreset, number> = {
  fast_preview: 1,
  high_detail: 3,
};

export function estimateMinutes(preset: JobPreset, imageCount: number): number {
  const photos = imageCount > 0 ? imageCount : 20;
  return Math.max(1, Math.round((photos / 20) * MINUTES_FOR_TWENTY[preset]));
}

export function estimateLabel(preset: JobPreset, imageCount: number | null): string {
  const count = imageCount !== null && imageCount > 0 ? imageCount : 20;
  const minutes = estimateMinutes(preset, count);
  const unit = minutes === 1 ? "minute" : "minutes";
  return `About ${minutes} ${unit} for ${count} photos. On 20 photos, fast preview is about 1 minute and high detail is about 3 minutes. Time scales with photo count.`;
}
