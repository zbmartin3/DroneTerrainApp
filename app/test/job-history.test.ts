import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { dateLabel, shortJobId } from "../shared/job-history.ts";

const helperUrl = new URL("../shared/job-history.ts", import.meta.url).href;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function labelInTimeZone(timeZone: string, iso: string): string {
  const script = `import { dateLabel } from ${JSON.stringify(helperUrl)}; process.stdout.write(dateLabel(${JSON.stringify(iso)}));`;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, TZ: timeZone },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test("job history timestamp is local date and 24-hour hour:minute", () => {
  const iso = "2026-12-20T20:48:00.000Z";
  assert.equal(labelInTimeZone("UTC", iso), "2026-12-20 20:48");
  assert.equal(labelInTimeZone("America/New_York", iso), "2026-12-20 15:48");
  assert.equal(labelInTimeZone("Asia/Tokyo", iso), "2026-12-21 05:48");
  assert.equal(dateLabel("not-a-date"), "not-a-date");
});

test("job history short id is the first 8 characters", () => {
  assert.equal(shortJobId("bea5773e-1111-4111-8111-111111111111"), "bea5773e");
  assert.equal(shortJobId("4131bb22-2222-4222-8222-222222222222"), "4131bb22");
});
