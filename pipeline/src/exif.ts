import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Read-only EXIF GPS and DJI XMP camera fields.
 * Promoted from tests/harness/exif.mts. The file is opened with O_RDONLY.
 * Header bytes stay in memory and are not written.
 */

export interface CameraFrame {
  readonly file: string;
  readonly bytes: number;
  readonly mtimeIso: string;
  readonly sha256: string;
  readonly gpsValid: boolean;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly model: string | null;
  readonly pixelWidth: number | null;
  readonly pixelHeight: number | null;
  readonly focalPixels: number | null;
  readonly relativeAltitudeM: number | null;
  readonly gimbalYawDeg: number | null;
  readonly gimbalPitchDeg: number | null;
  readonly rtkFlag: number | null;
  readonly exifError: string | null;
}

const TYPE_SIZE: Readonly<Record<number, number>> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  7: 1,
  9: 4,
  10: 8,
};

interface IfdEntry {
  readonly type: number;
  readonly count: number;
  readonly raw: Buffer;
}

function sha256File(filePath: string): string {
  const hash = createHash("sha256");
  const handle = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let position = 0;
    while (true) {
      const read = fs.readSync(handle, buffer, 0, buffer.length, position);
      if (read <= 0) break;
      hash.update(buffer.subarray(0, read));
      position += read;
    }
  } finally {
    fs.closeSync(handle);
  }
  return hash.digest("hex");
}

function readHeader(filePath: string): Buffer {
  const handle = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(512 * 1024);
    const read = fs.readSync(handle, buffer, 0, buffer.length, 0);
    return Buffer.from(buffer.subarray(0, read));
  } finally {
    fs.closeSync(handle);
  }
}

function extractJpegMeta(buffer: Buffer): {
  exif: Buffer | null;
  xmp: string | null;
  sof: { width: number; height: number } | null;
} {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error("not a JPEG");
  }
  let offset = 2;
  let exif: Buffer | null = null;
  let xmp: string | null = null;
  let sof: { width: number; height: number } | null = null;
  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xff) break;
    while (offset < buffer.length && buffer[offset] === 0xff) offset += 1;
    if (offset >= buffer.length) break;
    const marker = buffer[offset]!;
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) break;
    const payload = buffer.subarray(offset + 2, offset + length);
    offset += length;
    if ((marker === 0xc0 || marker === 0xc2) && payload.length >= 5 && sof === null) {
      sof = { height: payload.readUInt16BE(1), width: payload.readUInt16BE(3) };
    }
    if (marker !== 0xe1) continue;
    if (
      exif === null &&
      payload.length >= 6 &&
      payload.subarray(0, 6).toString("ascii") === "Exif\u0000\u0000"
    ) {
      exif = Buffer.from(payload.subarray(6));
    } else if (
      xmp === null &&
      payload.length >= 29 &&
      payload.subarray(0, 29).toString("ascii") === "http://ns.adobe.com/xap/1.0/\u0000"
    ) {
      xmp = payload.subarray(29).toString("utf8");
    }
  }
  return { exif, xmp, sof };
}

function parseIfd(tiff: Buffer, ifdOffset: number, littleEndian: boolean): Map<number, IfdEntry> | null {
  if (ifdOffset < 0 || ifdOffset + 2 > tiff.length) return null;
  const count = littleEndian ? tiff.readUInt16LE(ifdOffset) : tiff.readUInt16BE(ifdOffset);
  if (count > 256) return null;
  const entries = new Map<number, IfdEntry>();
  for (let index = 0; index < count; index += 1) {
    const entry = ifdOffset + 2 + index * 12;
    if (entry + 12 > tiff.length) return null;
    const tag = littleEndian ? tiff.readUInt16LE(entry) : tiff.readUInt16BE(entry);
    const type = littleEndian ? tiff.readUInt16LE(entry + 2) : tiff.readUInt16BE(entry + 2);
    const components = littleEndian ? tiff.readUInt32LE(entry + 4) : tiff.readUInt32BE(entry + 4);
    const valueField = littleEndian ? tiff.readUInt32LE(entry + 8) : tiff.readUInt32BE(entry + 8);
    const typeSize = TYPE_SIZE[type];
    if (typeSize === undefined) continue;
    const bytes = typeSize * components;
    if (!Number.isFinite(bytes) || bytes < 0 || bytes > tiff.length) continue;
    let raw: Buffer;
    if (bytes <= 4) {
      raw = Buffer.from(tiff.subarray(entry + 8, entry + 8 + bytes));
    } else if (valueField + bytes <= tiff.length) {
      raw = Buffer.from(tiff.subarray(valueField, valueField + bytes));
    } else {
      continue;
    }
    entries.set(tag, { type, count: components, raw });
  }
  return entries;
}

function readU32(raw: Buffer, offset: number, littleEndian: boolean, signed: boolean): number {
  if (signed) return littleEndian ? raw.readInt32LE(offset) : raw.readInt32BE(offset);
  return littleEndian ? raw.readUInt32LE(offset) : raw.readUInt32BE(offset);
}

function readRationals(entry: IfdEntry, littleEndian: boolean): number[] | null {
  if (entry.type !== 5 && entry.type !== 10) return null;
  const signed = entry.type === 10;
  const values: number[] = [];
  for (let index = 0; index < entry.count; index += 1) {
    const offset = index * 8;
    if (offset + 8 > entry.raw.length) return null;
    const numerator = readU32(entry.raw, offset, littleEndian, signed);
    const denominator = readU32(entry.raw, offset + 4, littleEndian, signed);
    if (denominator === 0) return null;
    values.push(numerator / denominator);
  }
  return values;
}

function readScalar(entry: IfdEntry, littleEndian: boolean): number | null {
  if (entry.type === 3 && entry.raw.length >= 2) {
    return littleEndian ? entry.raw.readUInt16LE(0) : entry.raw.readUInt16BE(0);
  }
  if (entry.type === 4 && entry.raw.length >= 4) {
    return littleEndian ? entry.raw.readUInt32LE(0) : entry.raw.readUInt32BE(0);
  }
  const rationals = readRationals(entry, littleEndian);
  return rationals && rationals.length > 0 ? (rationals[0] ?? null) : null;
}

function readAscii(entry: IfdEntry | undefined): string | null {
  if (entry === undefined || entry.type !== 2) return null;
  const text = entry.raw.toString("ascii").replace(/\0.*/, "").trim();
  return text === "" ? null : text;
}

function dmsToDegrees(parts: number[] | null): number | null {
  if (parts === null || parts.length < 3) return null;
  const degrees = parts[0];
  const minutes = parts[1];
  const seconds = parts[2];
  if (degrees === undefined || minutes === undefined || seconds === undefined) return null;
  if (!Number.isFinite(degrees) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) return null;
  return degrees + minutes / 60 + seconds / 3600;
}

function usableGps(latitude: number | null, longitude: number | null): boolean {
  if (latitude === null || longitude === null) return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return false;
  if (latitude === 0 && longitude === 0) return false;
  return true;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function xmpString(xmp: string | null, attribute: string): string | null {
  if (xmp === null) return null;
  const match = new RegExp(`${escapeRegex(attribute)}="([^"]*)"`).exec(xmp);
  return match?.[1] ?? null;
}

function xmpNumber(xmp: string | null, attribute: string): number | null {
  const text = xmpString(xmp, attribute);
  if (text === null) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function focalPixelsFromExif(
  exifIfd: Map<number, IfdEntry>,
  littleEndian: boolean,
  pixelWidth: number | null,
): number | null {
  if (pixelWidth === null || !(pixelWidth > 0)) return null;
  const focal = exifIfd.get(0x920a);
  const resolution = exifIfd.get(0xa20e);
  const unit = exifIfd.get(0xa210);
  if (focal === undefined || resolution === undefined || unit === undefined) return null;
  const focalMm = readScalar(focal, littleEndian);
  const pixelsPerUnit = readScalar(resolution, littleEndian);
  const unitCode = readScalar(unit, littleEndian);
  if (focalMm === null || pixelsPerUnit === null || pixelsPerUnit === 0 || unitCode === null) return null;
  const mmPerUnit = unitCode === 2 ? 25.4 : unitCode === 3 ? 10 : null;
  if (mmPerUnit === null) return null;
  const sensorWidthMm = (pixelWidth / pixelsPerUnit) * mmPerUnit;
  if (!(sensorWidthMm > 0) || !(focalMm > 0)) return null;
  return (focalMm / sensorWidthMm) * pixelWidth;
}

function readGps(
  tiff: Buffer,
  ifd0: Map<number, IfdEntry>,
  littleEndian: boolean,
): { latitude: number | null; longitude: number | null } {
  const pointer = ifd0.get(0x8825);
  if (pointer === undefined) return { latitude: null, longitude: null };
  const offset = readScalar(pointer, littleEndian);
  if (offset === null) return { latitude: null, longitude: null };
  const gps = parseIfd(tiff, offset, littleEndian);
  if (gps === null) return { latitude: null, longitude: null };
  const latitudeRef = readAscii(gps.get(1));
  const longitudeRef = readAscii(gps.get(3));
  const latitudeEntry = gps.get(2);
  const longitudeEntry = gps.get(4);
  let latitude = dmsToDegrees(latitudeEntry ? readRationals(latitudeEntry, littleEndian) : null);
  let longitude = dmsToDegrees(longitudeEntry ? readRationals(longitudeEntry, littleEndian) : null);
  if (latitude !== null && latitudeRef === "S") latitude = -latitude;
  if (longitude !== null && longitudeRef === "W") longitude = -longitude;
  return { latitude, longitude };
}

export function readCameraFrame(directory: string, fileName: string): CameraFrame {
  const filePath = path.join(directory, fileName);
  const stat = fs.statSync(filePath);
  const sha256 = sha256File(filePath);
  const base = {
    file: fileName,
    bytes: stat.size,
    mtimeIso: stat.mtime.toISOString(),
    sha256,
  };
  try {
    const header = readHeader(filePath);
    const { exif, xmp, sof } = extractJpegMeta(header);
    if (exif === null || exif.length < 8) throw new Error("JPEG has no EXIF APP1");
    const order = exif.subarray(0, 2).toString("ascii");
    if (order !== "II" && order !== "MM") throw new Error("EXIF byte order is not TIFF");
    const littleEndian = order === "II";
    const magic = littleEndian ? exif.readUInt16LE(2) : exif.readUInt16BE(2);
    if (magic !== 42) throw new Error("EXIF TIFF magic is not 42");
    const ifdOffset = littleEndian ? exif.readUInt32LE(4) : exif.readUInt32BE(4);
    const ifd0 = parseIfd(exif, ifdOffset, littleEndian);
    if (ifd0 === null) throw new Error("EXIF IFD0 is unreadable");
    const gps = readGps(exif, ifd0, littleEndian);
    const exifPointer = ifd0.get(0x8769);
    const exifOffset = exifPointer === undefined ? null : readScalar(exifPointer, littleEndian);
    const exifIfd =
      exifOffset === null ? new Map<number, IfdEntry>() : (parseIfd(exif, exifOffset, littleEndian) ?? new Map());
    const pixelWidthEntry = exifIfd.get(0xa002);
    const pixelHeightEntry = exifIfd.get(0xa003);
    const pixelWidth =
      (pixelWidthEntry === undefined ? null : readScalar(pixelWidthEntry, littleEndian)) ?? sof?.width ?? null;
    const pixelHeight =
      (pixelHeightEntry === undefined ? null : readScalar(pixelHeightEntry, littleEndian)) ?? sof?.height ?? null;
    const calibrated = xmpNumber(xmp, "drone-dji:CalibratedFocalLength");
    const focalPixels =
      calibrated !== null && calibrated > 0 ? calibrated : focalPixelsFromExif(exifIfd, littleEndian, pixelWidth);
    const model = readAscii(ifd0.get(0x0110)) ?? xmpString(xmp, "tiff:Model");
    const latitude = gps.latitude;
    const longitude = gps.longitude;
    return {
      ...base,
      gpsValid: usableGps(latitude, longitude),
      latitude,
      longitude,
      model,
      pixelWidth,
      pixelHeight,
      focalPixels,
      relativeAltitudeM: xmpNumber(xmp, "drone-dji:RelativeAltitude"),
      gimbalYawDeg: xmpNumber(xmp, "drone-dji:GimbalYawDegree"),
      gimbalPitchDeg: xmpNumber(xmp, "drone-dji:GimbalPitchDegree"),
      rtkFlag: xmpNumber(xmp, "drone-dji:RtkFlag"),
      exifError: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "EXIF read failed";
    return {
      ...base,
      gpsValid: false,
      latitude: null,
      longitude: null,
      model: null,
      pixelWidth: null,
      pixelHeight: null,
      focalPixels: null,
      relativeAltitudeM: null,
      gimbalYawDeg: null,
      gimbalPitchDeg: null,
      rtkFlag: null,
      exifError: message,
    };
  }
}
