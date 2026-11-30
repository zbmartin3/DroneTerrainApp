import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { readCameraFrame, type CameraFrame } from "./exif.ts";
import { PreflightBlockedError, PreflightError } from "./errors.ts";
import { WORKSPACE_ROOT } from "./paths.ts";

/** preflight.json shape from CONTRACT.json. Field names match the M0 harness. */
export interface BoundingBoxWgs84 {
  readonly min_lat: number;
  readonly min_lon: number;
  readonly max_lat: number;
  readonly max_lon: number;
}

export interface FootprintPoint {
  readonly file: string;
  readonly lat: number;
  readonly lon: number;
}

export interface PreflightReport {
  readonly source_dir: string;
  readonly image_count: number;
  readonly valid_gps_count: number;
  readonly bounding_box_wgs84: BoundingBoxWgs84;
  readonly footprint_points: readonly FootprintPoint[];
  readonly estimated_overlap_pct: number;
  readonly warnings: readonly string[];
  readonly pass: boolean;
}

interface GpsPhoto {
  readonly file: string;
  readonly lat: number;
  readonly lon: number;
  readonly yaw: number | null;
  readonly pitch: number | null;
  readonly relAlt: number | null;
  readonly focalPx: number | null;
  readonly pixelWidth: number | null;
  readonly pixelHeight: number | null;
  readonly model: string | null;
  readonly rtk: number | null;
}

const JPEG_NAME = /\.jpe?g$/i;

function assertInsideWorkspace(target: string): string {
  const resolved = path.resolve(target);
  const relative = path.relative(WORKSPACE_ROOT, resolved);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new PreflightError(`refusing to write outside ${WORKSPACE_ROOT}: ${resolved}`);
  }
  return resolved;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earth = 6_378_137;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(a)));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  return sorted[mid] ?? 0;
}

function range(values: readonly number[]): { min: number; max: number } | null {
  if (values.length === 0) return null;
  let min = values[0]!;
  let max = values[0]!;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

function clusterByLatitude(photos: readonly GpsPhoto[]): GpsPhoto[][] {
  const sorted = [...photos].sort((a, b) => a.lat - b.lat || a.file.localeCompare(b.file));
  const clusters: GpsPhoto[][] = [];
  for (const photo of sorted) {
    const current = clusters[clusters.length - 1];
    if (current === undefined) {
      clusters.push([photo]);
      continue;
    }
    const anchor = current[0]!;
    if (haversineMeters(anchor.lat, anchor.lon, photo.lat, anchor.lon) > 5) clusters.push([photo]);
    else current.push(photo);
  }
  return clusters;
}

function footprintMeters(photo: GpsPhoto): { along: number; cross: number } | null {
  if (
    photo.focalPx === null ||
    photo.pixelWidth === null ||
    photo.pixelHeight === null ||
    photo.relAlt === null ||
    !(photo.focalPx > 0) ||
    !(photo.relAlt > 0)
  ) {
    return null;
  }
  const topAlongTrack = photo.yaw !== null && Math.abs(Math.abs(photo.yaw) - 90) <= 20;
  const alongPx = topAlongTrack ? photo.pixelHeight : photo.pixelWidth;
  const crossPx = topAlongTrack ? photo.pixelWidth : photo.pixelHeight;
  return {
    along: (alongPx / photo.focalPx) * photo.relAlt,
    cross: (crossPx / photo.focalPx) * photo.relAlt,
  };
}

function meanForwardOverlap(line: readonly GpsPhoto[]): number | null {
  const ordered = [...line].sort((a, b) => a.lon - b.lon);
  const samples: number[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]!;
    const current = ordered[index]!;
    const previousFootprint = footprintMeters(previous);
    const currentFootprint = footprintMeters(current);
    if (previousFootprint === null || currentFootprint === null) continue;
    const along = (previousFootprint.along + currentFootprint.along) / 2;
    if (!(along > 0)) continue;
    const spacing = haversineMeters(previous.lat, previous.lon, current.lat, current.lon);
    samples.push(Math.min(100, Math.max(0, (1 - spacing / along) * 100)));
  }
  return average(samples);
}

function alongSpacings(line: readonly GpsPhoto[]): number[] {
  const ordered = [...line].sort((a, b) => a.lon - b.lon);
  const gaps: number[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]!;
    const current = ordered[index]!;
    gaps.push(haversineMeters(previous.lat, previous.lon, current.lat, current.lon));
  }
  return gaps;
}

function eastMeters(longitude: number, latitude: number, originLongitude: number): number {
  return (longitude - originLongitude) * 111_320 * Math.cos((latitude * Math.PI) / 180);
}

function unpairedSouth(south: readonly GpsPhoto[], north: readonly GpsPhoto[]): string[] {
  const origin = south[0]?.lon ?? 0;
  const latitude = average([...south, ...north].map((photo) => photo.lat)) ?? 0;
  const threshold = Math.max(median(alongSpacings(south)), 1);
  const northEast = north.map((photo) => eastMeters(photo.lon, latitude, origin));
  const unpaired: string[] = [];
  for (const photo of south) {
    const east = eastMeters(photo.lon, latitude, origin);
    let nearest = Number.POSITIVE_INFINITY;
    for (const value of northEast) nearest = Math.min(nearest, Math.abs(value - east));
    if (nearest > threshold) unpaired.push(photo.file);
  }
  return unpaired.sort();
}

function meanLat(line: readonly GpsPhoto[]): number {
  return average(line.map((photo) => photo.lat)) ?? 0;
}

function crossTrackMeters(south: readonly GpsPhoto[], north: readonly GpsPhoto[]): number {
  const longitude = average(south.map((photo) => photo.lon)) ?? 0;
  return haversineMeters(meanLat(south), longitude, meanLat(north), longitude);
}

function meanSideOverlap(south: readonly GpsPhoto[], north: readonly GpsPhoto[], crossMeters: number): number | null {
  const unpaired = new Set(unpairedSouth(south, north));
  const samples: number[] = [];
  for (const photo of south) {
    if (unpaired.has(photo.file)) continue;
    const footprint = footprintMeters(photo);
    if (footprint === null || !(footprint.cross > 0)) continue;
    samples.push(Math.min(100, Math.max(0, (1 - crossMeters / footprint.cross) * 100)));
  }
  return average(samples);
}

function lineInfo(label: string, line: readonly GpsPhoto[]): string {
  const files = [...line].sort((a, b) => a.file.localeCompare(b.file));
  const latitudes = range(line.map((photo) => photo.lat));
  const longitudes = range(line.map((photo) => photo.lon));
  const yaws = range(line.flatMap((photo) => (photo.yaw === null ? [] : [photo.yaw])));
  const yawText = yaws === null ? "gimbal yaw unknown" : `gimbal yaw ${round1(yaws.min)} to ${round1(yaws.max)} deg`;
  return `info: ${label} ${line.length} photos ${files[0]?.file ?? "?"}–${files[files.length - 1]?.file ?? "?"}, lat ${(latitudes?.min ?? 0).toFixed(6)} to ${(latitudes?.max ?? 0).toFixed(6)}, lon ${(longitudes?.max ?? 0).toFixed(6)} (east) to ${(longitudes?.min ?? 0).toFixed(6)} (west), ${yawText}.`;
}

function geometryNotes(photos: readonly GpsPhoto[]): { warnings: string[]; estimatedOverlapPct: number } {
  const warnings: string[] = [];
  if (photos.length === 0) {
    return {
      warnings: ["warning: no EXIF GPS points, so camera-geometry overlap was not estimated."],
      estimatedOverlapPct: 0,
    };
  }
  const clusters = clusterByLatitude(photos).sort((a, b) => meanLat(a) - meanLat(b));
  for (const [index, cluster] of clusters.entries()) {
    const label = clusters.length === 2 ? (index === 0 ? "south line" : "north line") : `latitude cluster ${index + 1}`;
    warnings.push(lineInfo(label, cluster));
  }
  const forwardSamples = clusters
    .map((cluster) => meanForwardOverlap(cluster))
    .filter((value): value is number => value !== null);
  const forward = average(forwardSamples);
  let side: number | null = null;
  if (clusters.length === 2) {
    const south = clusters[0]!;
    const north = clusters[1]!;
    const cross = crossTrackMeters(south, north);
    const unpaired = unpairedSouth(south, north);
    side = meanSideOverlap(south, north, cross);
    warnings.push(
      `warning: thin 2-line strip. cross-track ${round1(cross)} m. ${unpaired.length} frame(s) without a north-line pair: ${unpaired.join(", ") || "(none)"}.`,
    );
  } else if (clusters.length !== 1) {
    warnings.push(`warning: measured ${clusters.length} latitude cluster(s).`);
  }
  const models = [...new Set(photos.flatMap((photo) => (photo.model === null ? [] : [photo.model])))];
  const pitches = range(photos.flatMap((photo) => (photo.pitch === null ? [] : [photo.pitch])));
  const altitudes = range(photos.flatMap((photo) => (photo.relAlt === null ? [] : [photo.relAlt])));
  const rtkValues = [...new Set(photos.flatMap((photo) => (photo.rtk === null ? [] : [String(photo.rtk)])))];
  warnings.push(
    `info: camera ${models.join(", ") || "unknown"}, gimbal pitch ${pitches === null ? "unknown" : `${round1(pitches.min)} to ${round1(pitches.max)} deg`}, relative altitude ${altitudes === null ? "unknown" : `${round1(altitudes.min)} to ${round1(altitudes.max)} m`}, RtkFlag ${rtkValues.join(", ") || "missing"}.`,
  );
  let estimated = 0;
  if (forward !== null && side !== null) estimated = Math.min(forward, side);
  else if (forward !== null) estimated = forward;
  else if (side !== null) estimated = side;
  const estimatedOverlapPct = round1(estimated);
  warnings.push(
    `info: estimated_overlap_pct ${estimatedOverlapPct} is the minimum of mean along-track overlap (${forward === null ? "unavailable" : round1(forward)}) and paired cross-track overlap (${side === null ? "unavailable" : round1(side)}) from EXIF/XMP camera geometry.`,
  );
  return { warnings, estimatedOverlapPct };
}

function toGps(frame: CameraFrame): GpsPhoto | null {
  if (!frame.gpsValid || frame.latitude === null || frame.longitude === null) return null;
  return {
    file: frame.file,
    lat: frame.latitude,
    lon: frame.longitude,
    yaw: frame.gimbalYawDeg,
    pitch: frame.gimbalPitchDeg,
    relAlt: frame.relativeAltitudeM,
    focalPx: frame.focalPixels,
    pixelWidth: frame.pixelWidth,
    pixelHeight: frame.pixelHeight,
    model: frame.model,
    rtk: frame.rtkFlag,
  };
}

function mdlsNote(directory: string, photos: readonly GpsPhoto[]): string {
  let agreed = 0;
  let missing = 0;
  const disagreements: string[] = [];
  for (const photo of photos) {
    let output: string;
    try {
      output = execFileSync(
        "mdls",
        ["-name", "kMDItemLatitude", "-name", "kMDItemLongitude", path.join(directory, photo.file)],
        { encoding: "utf8" },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "mdls failed";
      return `info: mdls was not used (${message}). EXIF GPS was used for the report.`;
    }
    const read = (key: string): number | null => {
      const line = output.split("\n").find((item) => item.startsWith(`${key} `));
      const raw = line?.split("=")[1]?.trim();
      if (raw === undefined || raw === "(null)") return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    };
    const lat = read("kMDItemLatitude");
    const lon = read("kMDItemLongitude");
    if (lat === null || lon === null) {
      missing += 1;
      continue;
    }
    if (Math.abs(lat - photo.lat) > 1e-5 || Math.abs(lon - photo.lon) > 1e-5) disagreements.push(photo.file);
    else agreed += 1;
  }
  if (disagreements.length > 0) {
    return `warning: mdls disagrees with EXIF GPS for ${disagreements.join(", ")}. EXIF GPS was used for the report.`;
  }
  return `info: mdls GPS agrees with EXIF for ${agreed} file(s); mdls had no GPS for ${missing}.`;
}

/** Read a folder and build the contract preflight report. Does not write. */
export function inspectFolder(sourceDir: string): PreflightReport {
  const resolved = path.resolve(sourceDir);
  if (!path.isAbsolute(resolved)) throw new PreflightError(`source_dir is not absolute: ${sourceDir}`);
  let entryNames: string[];
  try {
    entryNames = fs.readdirSync(resolved);
  } catch (error) {
    throw new PreflightError(`cannot read source_dir ${resolved}`, { cause: error });
  }
  const jpegNames = entryNames.filter((name) => JPEG_NAME.test(name)).sort();
  const frames = jpegNames.map((name) => readCameraFrame(resolved, name));
  const photos = frames.flatMap((frame) => {
    const photo = toGps(frame);
    return photo === null ? [] : [photo];
  });
  const missing = frames.filter((frame) => !frame.gpsValid).map((frame) => frame.file);
  const imageCount = frames.length;
  const validGpsCount = photos.length;
  const pass = imageCount > 0 && missing.length === 0 && validGpsCount === imageCount;
  const geometry = geometryNotes(photos);
  const warnings: string[] = [];
  if (imageCount === 0) {
    warnings.push("error: no .jpg or .jpeg files in source_dir. Job submission is blocked.");
  } else if (!pass) {
    warnings.push(
      `error: missing usable EXIF GPS on ${missing.join(", ") || "(unknown files)"}. Job submission is blocked until every .jpg/.jpeg has usable GPS.`,
    );
  } else {
    warnings.push(`info: usable EXIF GPS on all ${imageCount} file(s).`);
  }
  for (const frame of frames) {
    if (frame.exifError !== null) warnings.push(`warning: ${frame.file} EXIF read failed: ${frame.exifError}`);
  }
  warnings.push(...geometry.warnings);
  if (photos.length > 0) warnings.push(mdlsNote(resolved, photos));
  const latitudes = photos.map((photo) => photo.lat);
  const longitudes = photos.map((photo) => photo.lon);
  const bounding =
    photos.length === 0
      ? { min_lat: 0, min_lon: 0, max_lat: 0, max_lon: 0 }
      : {
          min_lat: Math.min(...latitudes),
          min_lon: Math.min(...longitudes),
          max_lat: Math.max(...latitudes),
          max_lon: Math.max(...longitudes),
        };
  return {
    source_dir: resolved,
    image_count: imageCount,
    valid_gps_count: validGpsCount,
    bounding_box_wgs84: bounding,
    footprint_points: photos
      .map((photo) => ({ file: photo.file, lat: photo.lat, lon: photo.lon }))
      .sort((a, b) => a.file.localeCompare(b.file)),
    estimated_overlap_pct: geometry.estimatedOverlapPct,
    warnings,
    pass,
  };
}

/** Write preflight.json. The directory is created when it is inside the workspace. */
export function writePreflight(report: PreflightReport, outputPath: string): string {
  const resolved = assertInsideWorkspace(outputPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return resolved;
}

export function runPreflight(sourceDir: string, outputPath: string): PreflightReport {
  const report = inspectFolder(sourceDir);
  writePreflight(report, outputPath);
  return report;
}

/** Throw when the folder must not be submitted to NodeODM. */
export function assertSubmittable(report: PreflightReport): void {
  if (report.pass) return;
  const errors = report.warnings.filter((warning) => warning.startsWith("error:"));
  throw new PreflightBlockedError(
    errors.join(" ") || `preflight pass is false for ${report.source_dir}. Job submission is blocked.`,
  );
}
