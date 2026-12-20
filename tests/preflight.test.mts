import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { buildDevSamplePreflight, decideM0Pass, scaleFlightM0Status } from "./harness/preflight.mts";
import {
  DEV_SAMPLE_DIR,
  FINGERPRINT_LOG,
  NOTES_LOG,
  PREFLIGHT_LOG,
  REPO_ROOT,
  SCALE_FLIGHT_DIR,
  WORKSPACE_ROOT,
  expectedDevSampleNames,
  safeWriteFile,
} from "./harness/workspace.mts";
import { gitCheckIgnore, gitLsFiles, gitStatusPorcelain } from "./harness/containment.mts";

/**
 * M0 pass rule (also written into preflight.json warnings):
 * pass is true only when fixtures/dev_sample contains exactly
 * DJI_0035.JPG through DJI_0054.JPG and every file has usable EXIF GPS.
 * The known thin 2-line strip, ~25 m cross-track, east-end frames with no
 * north pair, FC6310 nadir geometry, and RtkFlag 0 are warnings/info.
 * They do not set pass to false. fixtures/scale_flight/ does not fail M0, empty or populated.
 * estimated_overlap_pct is EXIF/XMP camera geometry only, not a reconstruction.
 */

function stamp(directory: string): Record<string, { bytes: number; mtimeMs: number }> {
  const out: Record<string, { bytes: number; mtimeMs: number }> = {};
  for (const name of fs.readdirSync(directory).sort()) {
    const stat = fs.statSync(path.join(directory, name));
    out[name] = { bytes: stat.size, mtimeMs: stat.mtimeMs };
  }
  return out;
}

test("thin-strip warnings and scale_flight do not decide M0 pass", () => {
  assert.equal(decideM0Pass({ namesMatch: true, imageCount: 20, validGpsCount: 20 }), true);
  assert.equal(decideM0Pass({ namesMatch: true, imageCount: 20, validGpsCount: 19 }), false);
  assert.equal(decideM0Pass({ namesMatch: false, imageCount: 20, validGpsCount: 20 }), false);
  const scale = scaleFlightM0Status(SCALE_FLIGHT_DIR);
  assert.equal(scale.exists, true);
  assert.ok(scale.fileCount >= 0);
  assert.equal(scale.failsM0, false);
  assert.match(scale.note, /does not fail/);
  if (scale.fileCount > 0) {
    assert.match(scale.note, /contains \d+ directory entries/);
    assert.equal(scale.fileCount, fs.readdirSync(SCALE_FLIGHT_DIR).length);
  }
});

test("dev_sample preflight is acceptable to attempt NodeODM", { timeout: 120_000 }, () => {
  const listed = fs.readdirSync(DEV_SAMPLE_DIR).sort();
  assert.deepEqual(listed, [...expectedDevSampleNames()]);
  const before = stamp(DEV_SAMPLE_DIR);

  const { report, fingerprint } = buildDevSamplePreflight(DEV_SAMPLE_DIR);
  const after = stamp(DEV_SAMPLE_DIR);
  assert.deepEqual(after, before);

  assert.equal(report.source_dir, DEV_SAMPLE_DIR);
  assert.equal(report.image_count, 20);
  assert.equal(report.valid_gps_count, 20);
  assert.equal(report.pass, true);
  assert.equal(
    report.pass,
    decideM0Pass({
      namesMatch: true,
      imageCount: report.image_count,
      validGpsCount: report.valid_gps_count,
    }),
  );
  assert.equal(report.footprint_points.length, 20);
  assert.deepEqual(
    report.footprint_points.map((point) => point.file),
    [...expectedDevSampleNames()],
  );
  assert.deepEqual(Object.keys(report), [
    "source_dir",
    "image_count",
    "valid_gps_count",
    "bounding_box_wgs84",
    "footprint_points",
    "estimated_overlap_pct",
    "warnings",
    "pass",
  ]);
  assert.deepEqual(Object.keys(report.bounding_box_wgs84), [
    "min_lat",
    "min_lon",
    "max_lat",
    "max_lon",
  ]);
  assert.ok(report.bounding_box_wgs84.min_lat < report.bounding_box_wgs84.max_lat);
  assert.ok(report.bounding_box_wgs84.min_lon < report.bounding_box_wgs84.max_lon);
  for (const point of report.footprint_points) {
    assert.equal(Object.keys(point).join(","), "file,lat,lon");
    assert.ok(point.lat >= report.bounding_box_wgs84.min_lat);
    assert.ok(point.lat <= report.bounding_box_wgs84.max_lat);
    assert.ok(point.lon >= report.bounding_box_wgs84.min_lon);
    assert.ok(point.lon <= report.bounding_box_wgs84.max_lon);
  }
  assert.equal(typeof report.estimated_overlap_pct, "number");
  assert.ok(Number.isFinite(report.estimated_overlap_pct));
  assert.ok(report.estimated_overlap_pct >= 0 && report.estimated_overlap_pct <= 100);

  const warningText = report.warnings.join("\n");
  assert.match(warningText, /does not fail M0/);
  assert.match(warningText, /not a hard fail/);
  assert.match(warningText, /not a photogrammetry reconstruction/);
  assert.match(warningText, /thin 2-line strip/);
  assert.equal(warningText.includes("mdls disagrees"), false);

  const writtenReport = safeWriteFile(PREFLIGHT_LOG, `${JSON.stringify(report, null, 2)}\n`);
  const writtenFingerprint = safeWriteFile(FINGERPRINT_LOG, `${JSON.stringify(fingerprint, null, 2)}\n`);
  const scale = scaleFlightM0Status(SCALE_FLIGHT_DIR);
  const writtenNotes = safeWriteFile(
    NOTES_LOG,
    `${JSON.stringify(
      {
        milestone: "m0",
        scale_flight: scale,
        workspace_top_level: fs.readdirSync(WORKSPACE_ROOT),
        negative_log_dir_exists: fs.existsSync(path.join(WORKSPACE_ROOT, "logs", "qa", "negative")),
      },
      null,
      2,
    )}\n`,
  );

  assert.equal(fs.readFileSync(writtenReport, "utf8"), `${JSON.stringify(report, null, 2)}\n`);
  assert.ok(fs.statSync(writtenFingerprint).size < 20_000);
  assert.ok(fs.statSync(writtenReport).size < 50_000);
  assert.equal(fingerprint.files.length, 20);
  assert.equal(new Set(fingerprint.files.map((file) => file.sha256)).size, 20);
  for (const file of fingerprint.files) {
    assert.equal(file.sha256.length, 64);
    assert.equal(fs.statSync(path.join(DEV_SAMPLE_DIR, file.name)).size, file.bytes);
  }

  for (const logPath of [writtenReport, writtenFingerprint, writtenNotes]) {
    assert.ok(logPath.startsWith(`${WORKSPACE_ROOT}${path.sep}logs${path.sep}`));
    assert.ok(path.relative(REPO_ROOT, logPath).startsWith(".."));
    const outside = gitCheckIgnore(REPO_ROOT, logPath);
    assert.equal(outside.ignored, false);
    assert.match(outside.detail, /outside repository/);
  }
  const ignoredIfInsideRepo = gitCheckIgnore(REPO_ROOT, "logs/m0-qa/preflight.json");
  assert.equal(ignoredIfInsideRepo.ignored, true);
  assert.match(ignoredIfInsideRepo.detail, /logs\//);
  const status = gitStatusPorcelain(REPO_ROOT);
  assert.equal(status.includes("preflight.json"), false);
  assert.equal(status.includes("m0-qa"), false);
  assert.equal(gitLsFiles(REPO_ROOT).some((file) => file.includes("preflight.json")), false);
  assert.equal(fs.existsSync(path.join(WORKSPACE_ROOT, "logs", "qa", "negative")), false);

  console.log(
    JSON.stringify(
      {
        image_count: report.image_count,
        valid_gps_count: report.valid_gps_count,
        bounding_box_wgs84: report.bounding_box_wgs84,
        estimated_overlap_pct: report.estimated_overlap_pct,
        pass: report.pass,
        warnings: report.warnings,
        scale_flight: scale,
      },
      null,
      2,
    ),
  );
});
