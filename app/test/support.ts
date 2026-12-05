import { reduce, initialSnapshot } from "../electron/job-machine.ts";
import type { AppSnapshot, PreflightView } from "../shared/types.ts";

export function sampleReport(pass: boolean, imageCount = 20): PreflightView {
  const points = pass
    ? [
        { file: "DJI_0035.JPG", lat: 34.25243, lon: -85.18721 },
        { file: "DJI_0054.JPG", lat: 34.25266, lon: -85.18646 },
      ]
    : [{ file: "DJI_0035.JPG", lat: 34.25243, lon: -85.18721 }];
  return {
    source_dir: "/photos/flight",
    image_count: imageCount,
    valid_gps_count: pass ? imageCount : Math.max(0, imageCount - 1),
    bounding_box_wgs84: { min_lat: 34.25243, min_lon: -85.18721, max_lat: 34.25266, max_lon: -85.18646 },
    footprint_points: points,
    estimated_overlap_pct: 68,
    warnings: pass
      ? ["info: usable EXIF GPS on all files."]
      : ["error: missing usable EXIF GPS on DJI_0036.JPG. Job submission is blocked until every .jpg/.jpeg has usable GPS."],
    pass,
  };
}

export function readyToRun(pass = true): AppSnapshot {
  let state = reduce(initialSnapshot(), { type: "environment_ready" });
  state = reduce(state, { type: "preflight_ready", report: sampleReport(pass) });
  return state;
}
