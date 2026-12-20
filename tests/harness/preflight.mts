import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { readCameraFrame, type CameraFrame } from "./exif.mts";
import { expectedDevSampleNames } from "./workspace.mts";

/**
 * M0 pass rule for fixtures/dev_sample.
 *
 * `pass` is true only when the folder is acceptable to attempt NodeODM:
 *   - directory entries are exactly DJI_0035.JPG through DJI_0054.JPG
 *   - every one of those files has usable EXIF GPS
 * The known thin 2-line strip (cross-track about 25 m, east-end frames with
 * no north pair, FC6310 nadir, RtkFlag 0) is recorded in `warnings` as
 * warnings or info. Those observations do not set `pass` to false.
 * fixtures/scale_flight/ is not an input. Empty or populated, it does not fail M0.
 * `estimated_overlap_pct` is the minimum of mean along-track overlap and
 * paired cross-track overlap from EXIF/XMP camera geometry (GPS spacing,
 * relative altitude, focal length, image size). It is not a reconstruction.
 * A mocked .glb is not evidence and is not read.
 */
export const M0_PASS_RULE =
  "M0 pass rule: pass is true only when source_dir contains exactly DJI_0035.JPG through DJI_0054.JPG (20 files, no extras) and every file has usable EXIF GPS. The known thin 2-line strip, cross-track spacing, unpaired east-end frames, nadir FC6310 geometry, and RtkFlag are warnings or info. They do not set pass to false. An empty fixtures/scale_flight/ does not fail M0. estimated_overlap_pct is a forward/side estimate from EXIF and XMP camera geometry only. It is not a photogrammetry reconstruction and a mocked mesh is not evidence.";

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

/** preflight.json shape from CONTRACT.json. */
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

export interface FingerprintFile {
  readonly name: string;
  readonly bytes: number;
  readonly mtime_iso: string;
  readonly sha256: string;
}

export interface FixtureFingerprint {
  readonly source_dir: string;
  readonly files: readonly FingerprintFile[];
}

export interface DevSamplePreflight {
  readonly report: PreflightReport;
  readonly fingerprint: FixtureFingerprint;
}

export interface ScaleFlightStatus {
  readonly exists: boolean;
  readonly fileCount: number;
  readonly failsM0: false;
  readonly note: string;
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

export function decideM0Pass(input: {
  readonly namesMatch: boolean;
  readonly imageCount: number;
  readonly validGpsCount: number;
}): boolean {
  return input.namesMatch && input.imageCount === 20 && input.validGpsCount === 20;
}

export function scaleFlightM0Status(directory: string): ScaleFlightStatus {
  if (!fs.existsSync(directory)) {
    return {
      exists: false,
      fileCount: 0,
      failsM0: false,
      note: "fixtures/scale_flight/ is absent. An empty or absent M4 fixture does not fail M0.",
    };
  }
  const fileCount = fs.readdirSync(directory).length;
  const note =
    fileCount === 0
      ? "fixtures/scale_flight/ is empty. That is expected at M0 and does not fail M0."
      : `fixtures/scale_flight/ contains ${fileCount} directory entries. M0 does not fail because of scale_flight.`;
  return { exists: true, fileCount, failsM0: false, note };
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earth = 6_378_137;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLon / 2) ** 2;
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
    const northSouth = haversineMeters(anchor.lat, anchor.lon, photo.lat, anchor.lon);
    if (northSouth > 5) clusters.push([photo]);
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
  const yaw = photo.yaw;
  const topAlongTrack = yaw !== null && Math.abs(Math.abs(yaw) - 90) <= 20;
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
  // A frame still has a neighbor on the other line when it lies within one
  // capture interval of that line's along-track extent.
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

function meanSideOverlap(
  south: readonly GpsPhoto[],
  north: readonly GpsPhoto[],
  crossMeters: number,
): number | null {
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
  const yawText =
    yaws === null
      ? "gimbal yaw unknown"
      : `gimbal yaw ${round1(yaws.min)} to ${round1(yaws.max)} deg`;
  const first = files[0]?.file ?? "?";
  const last = files[files.length - 1]?.file ?? "?";
  return `info: ${label} ${line.length} photos ${first}–${last}, lat ${(latitudes?.min ?? 0).toFixed(6)} to ${(latitudes?.max ?? 0).toFixed(6)}, lon ${(longitudes?.max ?? 0).toFixed(6)} (east) to ${(longitudes?.min ?? 0).toFixed(6)} (west), ${yawText}.`;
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

  let forward: number | null = null;
  let side: number | null = null;
  const forwardSamples = clusters
    .map((cluster) => meanForwardOverlap(cluster))
    .filter((value): value is number => value !== null);
  forward = average(forwardSamples);

  if (clusters.length === 2) {
    const south = clusters[0]!;
    const north = clusters[1]!;
    const cross = crossTrackMeters(south, north);
    const unpaired = unpairedSouth(south, north);
    side = meanSideOverlap(south, north, cross);
    warnings.push(
      `warning: thin 2-line strip. cross-track ${round1(cross)} m. ${unpaired.length} frame(s) without a north-line pair: ${unpaired.join(", ") || "(none)"}. Accepted for an M0 NodeODM attempt; this shape is not a hard fail.`,
    );
  } else {
    warnings.push(
      `warning: measured ${clusters.length} latitude cluster(s), not a 2-line strip. Recorded as a warning; this does not by itself set pass to false.`,
    );
  }

  const models = [...new Set(photos.flatMap((photo) => (photo.model === null ? [] : [photo.model])))];
  const pitches = range(photos.flatMap((photo) => (photo.pitch === null ? [] : [photo.pitch])));
  const altitudes = range(photos.flatMap((photo) => (photo.relAlt === null ? [] : [photo.relAlt])));
  const rtkValues = [...new Set(photos.flatMap((photo) => (photo.rtk === null ? [] : [String(photo.rtk)])))];
  const pitchText = pitches === null ? "unknown" : `${round1(pitches.min)} to ${round1(pitches.max)} deg`;
  const altitudeText =
    altitudes === null ? "unknown" : `${round1(altitudes.min)} to ${round1(altitudes.max)} m`;
  warnings.push(
    `info: camera ${models.join(", ") || "unknown"}, gimbal pitch ${pitchText}, relative altitude ${altitudeText}, RtkFlag ${rtkValues.join(", ") || "missing"}. Nadir and RTK fields are info, not a hard fail.`,
  );

  let estimated = 0;
  if (forward !== null && side !== null) estimated = Math.min(forward, side);
  else if (forward !== null) estimated = forward;
  else if (side !== null) estimated = side;
  const estimatedOverlapPct = round1(estimated);
  const forwardText = forward === null ? "unavailable" : `${round1(forward)}`;
  const sideText = side === null ? "unavailable" : `${round1(side)}`;
  warnings.push(
    `info: estimated_overlap_pct ${estimatedOverlapPct} is the minimum of mean along-track overlap (${forwardText}) and paired cross-track overlap (${sideText}) from EXIF/XMP camera geometry. It is not a photogrammetry reconstruction. A mocked .glb is not evidence.`,
  );
  return { warnings, estimatedOverlapPct };
}

function mdlsLatLon(filePath: string): { lat: number | null; lon: number | null } {
  const output = execFileSync(
    "mdls",
    ["-name", "kMDItemLatitude", "-name", "kMDItemLongitude", filePath],
    { encoding: "utf8" },
  );
  const read = (key: string): number | null => {
    const line = output.split("\n").find((item) => item.startsWith(`${key} `));
    const raw = line?.split("=")[1]?.trim();
    if (raw === undefined || raw === "(null)") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };
  return { lat: read("kMDItemLatitude"), lon: read("kMDItemLongitude") };
}

function mdlsNotes(directory: string, photos: readonly GpsPhoto[]): string[] {
  let agreed = 0;
  let missing = 0;
  const disagreements: string[] = [];
  for (const photo of photos) {
    let spot: { lat: number | null; lon: number | null };
    try {
      spot = mdlsLatLon(path.join(directory, photo.file));
    } catch (error) {
      const message = error instanceof Error ? error.message : "mdls failed";
      return [`info: mdls was not used (${message}). EXIF GPS was used for the report.`];
    }
    if (spot.lat === null || spot.lon === null) {
      missing += 1;
      continue;
    }
    if (Math.abs(spot.lat - photo.lat) > 1e-5 || Math.abs(spot.lon - photo.lon) > 1e-5) {
      disagreements.push(photo.file);
    } else {
      agreed += 1;
    }
  }
  if (disagreements.length > 0) {
    return [
      `warning: mdls disagrees with EXIF GPS for ${disagreements.join(", ")}. EXIF GPS was used for the report.`,
    ];
  }
  return [`info: mdls GPS agrees with EXIF for ${agreed} file(s); mdls had no GPS for ${missing}.`];
}

function boundingBox(photos: readonly GpsPhoto[]): BoundingBoxWgs84 {
  if (photos.length === 0) {
    return { min_lat: 0, min_lon: 0, max_lat: 0, max_lon: 0 };
  }
  const latitudes = photos.map((photo) => photo.lat);
  const longitudes = photos.map((photo) => photo.lon);
  return {
    min_lat: Math.min(...latitudes),
    min_lon: Math.min(...longitudes),
    max_lat: Math.max(...latitudes),
    max_lon: Math.max(...longitudes),
  };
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

export function buildDevSamplePreflight(directory: string): DevSamplePreflight {
  const sourceDir = path.resolve(directory);
  const entryNames = fs.readdirSync(sourceDir);
  const expected = expectedDevSampleNames();
  const expectedSet = new Set(expected);
  const namesMatch =
    entryNames.length === expected.length && entryNames.every((name) => expectedSet.has(name));
  const jpegNames = entryNames.filter((name) => /\.jpe?g$/i.test(name)).sort();
  const frames = jpegNames.map((name) => readCameraFrame(sourceDir, name));
  const photos = frames.flatMap((frame) => {
    const photo = toGps(frame);
    return photo === null ? [] : [photo];
  });
  const imageCount = frames.length;
  const validGpsCount = photos.length;
  const pass = decideM0Pass({ namesMatch, imageCount, validGpsCount });
  const geometry = geometryNotes(photos);
  const warnings: string[] = [M0_PASS_RULE];
  if (!namesMatch) {
    warnings.push(
      `warning: directory entries are not exactly DJI_0035.JPG–DJI_0054.JPG. entries: ${entryNames.sort().join(", ") || "(none)"}.`,
    );
  } else {
    warnings.push("info: directory entries are exactly DJI_0035.JPG through DJI_0054.JPG.");
  }
  if (validGpsCount === imageCount && imageCount === 20) {
    warnings.push("info: usable EXIF GPS on all 20 files.");
  } else {
    warnings.push(`warning: usable EXIF GPS on ${validGpsCount} of ${imageCount} JPEG file(s).`);
  }
  for (const frame of frames) {
    if (frame.exifError !== null) warnings.push(`warning: ${frame.file} EXIF read failed: ${frame.exifError}`);
  }
  warnings.push(...geometry.warnings);
  const hashes = new Set(frames.map((frame) => frame.sha256));
  if (frames.length > 0 && hashes.size === frames.length) {
    warnings.push(`info: ${frames.length} distinct sha256 digests; files are not byte-for-byte duplicates.`);
  } else if (frames.length > 0) {
    warnings.push(
      `warning: duplicate JPEG contents (${frames.length} files, ${hashes.size} digests). Recorded as a warning; pass still follows the file-set and EXIF GPS rule.`,
    );
  }
  warnings.push(...mdlsNotes(sourceDir, photos));

  const report: PreflightReport = {
    source_dir: sourceDir,
    image_count: imageCount,
    valid_gps_count: validGpsCount,
    bounding_box_wgs84: boundingBox(photos),
    footprint_points: photos
      .map((photo) => ({ file: photo.file, lat: photo.lat, lon: photo.lon }))
      .sort((a, b) => a.file.localeCompare(b.file)),
    estimated_overlap_pct: geometry.estimatedOverlapPct,
    warnings,
    pass,
  };
  const fingerprint: FixtureFingerprint = {
    source_dir: sourceDir,
    files: frames.map((frame) => ({
      name: frame.file,
      bytes: frame.bytes,
      mtime_iso: frame.mtimeIso,
      sha256: frame.sha256,
    })),
  };
  return { report, fingerprint };
}
