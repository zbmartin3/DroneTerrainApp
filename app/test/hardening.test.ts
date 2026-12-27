import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { confirmTarget, createDialogGate } from "../electron/confirm-dialog.ts";
import { memoryLogLine } from "../electron/process-memory.ts";
import { RENDERER_CSP } from "../shared/csp.ts";
import { exportStatusTone } from "../shared/export-status.ts";

test("export canceled uses a neutral tone", () => {
  assert.equal(exportStatusTone("Export canceled."), "neutral");
  assert.equal(exportStatusTone("Copied the terrain model."), "ok");
  assert.equal(exportStatusTone("Choose a folder inside the DroneTerrainApp workspace."), "error");
});

test("a second confirm while a sheet is open does not open another sheet", async () => {
  const gate = createDialogGate();
  let shows = 0;
  let release = (): void => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = gate.exclusive(async () => {
    shows += 1;
    await opened;
    return "done";
  }, "busy");
  const second = await gate.exclusive(async () => {
    shows += 1;
    return "second";
  }, "busy");
  assert.equal(second, "busy");
  assert.equal(shows, 1);
  assert.equal(gate.busy(), true);
  release();
  assert.equal(await first, "done");
  assert.equal(gate.busy(), false);
});

test("the packaged entry is precompiled JavaScript", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const config = fs.readFileSync(path.join(here, "../../electron-builder.config.cjs"), "utf8");
  const bundle = fs.readFileSync(path.join(here, "../scripts/bundle.ts"), "utf8");
  assert.match(config, /main: "app\/dist\/main\.mjs"/);
  assert.match(config, /identity: "-"/);
  assert.match(bundle, /format: "esm"/);
  assert.equal(/require\(["']tsx/.test(config), false);
  assert.equal(bundle.includes("tsx/cjs"), false);
});

test("the confirm dialog is attached to the window when one exists", () => {
  const window = { id: 7 };
  const attached = confirmTarget(window);
  assert.equal(attached.kind, "window");
  if (attached.kind === "window") assert.equal(attached.parent, window);
  assert.equal(confirmTarget(null).kind, "app");
});

test("the renderer policy has no insecure source", () => {
  assert.match(RENDERER_CSP, /default-src 'self'/);
  assert.match(RENDERER_CSP, /script-src 'self'/);
  assert.equal(RENDERER_CSP.includes("unsafe-eval"), false);
  assert.equal(RENDERER_CSP.includes("unsafe-inline"), false);
  assert.equal(RENDERER_CSP.includes("*"), false);
});

test("high detail memory log includes renderer and GPU working sets", () => {
  const line = memoryLogLine("high_detail", [
    { type: "Browser", workingSetKb: 100 },
    { type: "Tab", workingSetKb: 4096 },
    { type: "GPU", workingSetKb: 2048 },
    { type: "GPU", workingSetKb: 16 },
  ]);
  assert.equal(line, "m4-memory preset=high_detail renderer_kb=4096 gpu_kb=2064");
});
