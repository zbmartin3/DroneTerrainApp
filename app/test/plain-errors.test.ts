import assert from "node:assert/strict";
import test from "node:test";

import { JobError, OrbStackError, PreflightBlockedError } from "../../pipeline/src/errors.ts";
import { containerRecoveredError, isContainerError, plainError } from "../electron/plain-errors.ts";

test("pipeline errors become plain sentences without commands", () => {
  const stopped = plainError(new OrbStackError("orb start failed (spawn orb ENOENT). open -a OrbStack failed."));
  assert.equal(stopped.title, "OrbStack is not running");
  assert.doesNotMatch(stopped.detail, /orb start|ENOENT|open -a/);

  const gps = plainError(new PreflightBlockedError("error: missing usable EXIF GPS on DJI_0036.JPG."));
  assert.match(gps.detail, /GPS/);

  const empty = plainError(new PreflightBlockedError("error: no .jpg or .jpeg files in source_dir."));
  assert.match(empty.detail, /no JPEG photos/);

  const memory = plainError(new JobError("task failed: std::bad_alloc"));
  assert.match(memory.detail, /out of memory/);

  const commandLeak = plainError(new JobError("docker compose up failed"));
  assert.doesNotMatch(commandLeak.detail, /docker compose/);
});

test("a stopped container can be described after a restart", () => {
  assert.equal(isContainerError(new JobError("task failed")), false);
  assert.match(containerRecoveredError(true).detail, /started again/);
  assert.match(containerRecoveredError(false).detail, /could not be started/);
});
