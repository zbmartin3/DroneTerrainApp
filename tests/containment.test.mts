import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { auditComposeVolumes } from "./harness/compose-audit.mts";
import { gitLsFiles, gitPathViolation } from "./harness/containment.mts";
import {
  COMPOSE_FILE,
  REPO_ROOT,
  RUNTIME_BIND_SOURCE,
  WORKSPACE_ROOT,
  resolveInsideWorkspace,
} from "./harness/workspace.mts";

test("git ls-files has no jpeg, glb, dmg, app bundle, runtime, fixtures, builds, or logs", () => {
  const workspaceRepo = path.join(WORKSPACE_ROOT, "repo");
  const worktreesRoot = path.join(WORKSPACE_ROOT, "worktrees") + path.sep;
  assert.ok(
    REPO_ROOT === workspaceRepo || REPO_ROOT.startsWith(worktreesRoot),
    `checkout ${REPO_ROOT} must be ${workspaceRepo} or an isolated worktree under ${worktreesRoot}`,
  );
  const violations = gitLsFiles(REPO_ROOT).flatMap((file) => {
    const violation = gitPathViolation(file);
    return violation === null ? [] : [violation];
  });
  assert.deepEqual(violations, []);
  assert.equal(gitPathViolation("app/electron/main.ts"), null);
  assert.match(gitPathViolation("Apps/DroneTerrain.app/Contents/Info.plist") ?? "", /\.app bundle/);
  assert.match(gitPathViolation("fixtures/dev_sample/DJI_0035.JPG") ?? "", /forbidden extension/);
  assert.match(gitPathViolation("runtime/jobs/a/metadata.json") ?? "", /runtime/);
  assert.match(gitPathViolation("logs/m0-qa/preflight.json") ?? "", /logs/);
});

test("compose.yaml bind-mounts runtime and has no named or anonymous job-data volumes", () => {
  const yaml = fs.readFileSync(COMPOSE_FILE, "utf8");
  const audit = auditComposeVolumes(yaml);
  assert.equal(audit.ok, true, audit.errors.join("\n"));
  assert.equal(audit.mounts.length, 2);
  assert.ok(
    audit.mounts.every((mount) => mount.type === "bind" && mount.source === RUNTIME_BIND_SOURCE),
  );
  assert.deepEqual(
    audit.mounts.map((mount) => mount.target),
    ["/var/www/data", RUNTIME_BIND_SOURCE],
  );

  const named = auditComposeVolumes(`
services:
  nodeodm:
    volumes:
      - type: volume
        source: jobdata
        target: /var/www/data
`);
  assert.equal(named.ok, false);

  const anonymous = auditComposeVolumes(`
services:
  nodeodm:
    volumes:
      - /var/www/data
`);
  assert.equal(anonymous.ok, false);

  const shortNamed = auditComposeVolumes(`
services:
  nodeodm:
    volumes:
      - jobdata:/var/www/data
`);
  assert.equal(shortNamed.ok, false);

  const topLevel = auditComposeVolumes(`
services:
  nodeodm:
    image: example
volumes:
  jobdata:
`);
  assert.equal(topLevel.ok, false);

  const fixturesBind = auditComposeVolumes(`
services:
  nodeodm:
    volumes:
      - type: bind
        source: ${path.join(WORKSPACE_ROOT, "fixtures", "dev_sample")}
        target: /var/www/data
`);
  assert.equal(fixturesBind.ok, false);
});

test("the harness write guard stays inside the workspace and does not create logs/qa/negative", () => {
  assert.throws(() => resolveInsideWorkspace("/tmp/m0-preflight.json"), /outside/);
  assert.throws(
    () => resolveInsideWorkspace(path.join(WORKSPACE_ROOT, "..", "outside.json")),
    /outside/,
  );
  assert.throws(
    () => resolveInsideWorkspace(path.join(WORKSPACE_ROOT, "logs", "qa", "negative", "preflight.json")),
    /negative/,
  );
  const allowedLog = path.join(WORKSPACE_ROOT, "logs", "m0-qa", "preflight.json");
  const allowed = resolveInsideWorkspace(allowedLog);
  assert.equal(allowed, allowedLog);
  assert.equal(fs.existsSync(path.join(WORKSPACE_ROOT, "logs", "qa", "negative")), false);
  console.log(`workspace top-level: ${fs.readdirSync(WORKSPACE_ROOT).join(", ")}`);
});
