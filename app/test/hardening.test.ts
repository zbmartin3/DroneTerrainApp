import assert from "node:assert/strict";
import test from "node:test";

import { confirmTarget } from "../electron/confirm-dialog.ts";
import { memoryLogLine } from "../electron/process-memory.ts";
import { RENDERER_CSP } from "../shared/csp.ts";
import { exportStatusTone } from "../shared/export-status.ts";

test("export canceled uses a neutral tone", () => {
  assert.equal(exportStatusTone("Export canceled."), "neutral");
  assert.equal(exportStatusTone("Copied the terrain model."), "ok");
  assert.equal(exportStatusTone("Choose a folder inside the DroneTerrainApp workspace."), "error");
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
