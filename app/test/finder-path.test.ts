import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runCommand } from "../../pipeline/src/command.ts";
import { finderToolPathDirs, resolveTool, withFinderToolPath } from "../../pipeline/src/tool-path.ts";

const FINDER_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

test("Finder PATH augmentation includes usr local, Homebrew, and OrbStack bin", () => {
  const home = os.homedir();
  const env = withFinderToolPath({ PATH: FINDER_PATH }, home);
  const parts = (env.PATH ?? "").split(path.delimiter);
  for (const dir of finderToolPathDirs(home)) {
    assert.ok(parts.includes(dir), `missing ${dir}`);
  }
  assert.equal(parts.includes("/usr/bin"), true);
});

test("orb and docker resolve from a Finder-limited PATH", () => {
  const env = { PATH: FINDER_PATH, HOME: os.homedir() };
  const orb = resolveTool("orb", env);
  const docker = resolveTool("docker", env);
  assert.notEqual(orb, "orb");
  assert.notEqual(docker, "docker");
  assert.equal(path.isAbsolute(orb), true);
  assert.equal(path.isAbsolute(docker), true);
});

test("orb status and docker compose run with a Finder-limited PATH", async () => {
  const env = { ...process.env, PATH: FINDER_PATH };
  const status = await runCommand("orb", ["status"], { env });
  assert.match(`${status.stdout}\n${status.stderr}`, /Running|Stopped/i);
  const compose = await runCommand("docker", ["compose", "version"], { env });
  assert.match(`${compose.stdout}\n${compose.stderr}`, /compose/i);
});
