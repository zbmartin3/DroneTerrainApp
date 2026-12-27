import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";
import { createServer } from "vite";

import { workspaceRoot } from "../electron/workspace.ts";
import { buildPreload } from "../scripts/bundle.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const jobId = "bea5773e-c945-48b2-bed7-3ac20c7088e2";
const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;

function copyJobIntoIsolatedWorkspace(): string {
  const source = path.join(workspaceRoot(), "runtime", "jobs", jobId);
  const root = path.join(workspaceRoot(), "logs", "m4", "viewer-strictmode");
  fs.mkdirSync(root, { recursive: true });
  const isolated = fs.mkdtempSync(path.join(root, "ws-"));
  const dest = path.join(isolated, "runtime", "jobs", jobId);
  fs.mkdirSync(dest, { recursive: true });
  fs.mkdirSync(path.join(isolated, "runtime", "app-data"), { recursive: true });
  for (const name of ["model.glb", "metadata.json", "design-overlay.json", "orthomosaic.tif", "preflight.json"]) {
    const from = path.join(source, name);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dest, name));
  }
  return isolated;
}

async function readCanvasAttributes(page: { evaluate: (fn: () => unknown) => Promise<unknown> }): Promise<{
  alpha: boolean | null;
  antialias: boolean | null;
  powerPreference: string | null;
  lost: boolean | null;
}> {
  return (await page.evaluate(() => {
    const root = globalThis as unknown as {
      document: {
        querySelector: (selector: string) => {
          getContext: (id: string) => {
            getContextAttributes: () => { alpha?: boolean; antialias?: boolean; powerPreference?: string } | null;
            isContextLost: () => boolean;
          } | null;
        } | null;
      };
    };
    const canvas = root.document.querySelector('[data-testid="terrain-canvas"]');
    if (!canvas) return { alpha: null, antialias: null, powerPreference: null, lost: null };
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return { alpha: null, antialias: null, powerPreference: null, lost: null };
    const attrs = gl.getContextAttributes();
    return {
      alpha: attrs?.alpha ?? null,
      antialias: attrs?.antialias ?? null,
      powerPreference: attrs?.powerPreference ?? null,
      lost: gl.isContextLost(),
    };
  })) as { alpha: boolean | null; antialias: boolean | null; powerPreference: string | null; lost: boolean | null };
}

test("dev StrictMode remount opens the saved job without losing the WebGL canvas", { timeout: 240_000 }, async () => {
  const isolated = copyJobIntoIsolatedWorkspace();
  await buildPreload();
  // Bind a free port so this viewer-only check can run while another app holds 5173.
  const server = await createServer({
    configFile: path.join(repoRoot, "app/vite.config.ts"),
    server: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  try {
    await server.listen();
  } catch (error) {
    await server.close();
    fs.rmSync(isolated, { recursive: true, force: true });
    throw error;
  }
  const url = server.resolvedUrls?.local?.[0];
  if (url === undefined) {
    await server.close();
    fs.rmSync(isolated, { recursive: true, force: true });
    throw new Error("The renderer server did not report a local URL.");
  }

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.VITE_DEV_SERVER_URL = url;
  env.DRONE_TERRAIN_HEADLESS = "1";
  env.DRONE_TERRAIN_VIEWER_ONLY = "1";
  env.DRONE_TERRAIN_WORKSPACE_ROOT = isolated;
  delete env.ELECTRON_RUN_AS_NODE;

  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
  const pageErrors: string[] = [];
  try {
    app = await electron.launch({
      executablePath: electronPath,
      args: [path.join(repoRoot, "app/electron/bootstrap.cjs")],
      cwd: repoRoot,
      env,
      timeout: 120_000,
    });
    const page = await app.firstWindow();
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    await page.waitForSelector('[data-testid="open-saved-models"]', { timeout: 60_000 });

    for (let cycle = 0; cycle < 2; cycle += 1) {
      if ((await page.locator(`[data-testid="saved-job"][data-job-id="${jobId}"]`).count()) === 0) {
        await page.getByTestId("open-saved-models").click();
      }
      await page.waitForSelector(`[data-testid="saved-job"][data-job-id="${jobId}"]`, { timeout: 15_000 });
      await page.locator(`[data-testid="saved-job"][data-job-id="${jobId}"]`).click();
      await page.waitForSelector('[data-testid="terrain-viewer"][data-viewer-status="ready"]', { timeout: 120_000 });
      const attrs = await readCanvasAttributes(page);
      const designCount = await page.getByTestId("terrain-viewer").getAttribute("data-design-count");
      const canvasCount = await page.getByTestId("terrain-canvas").count();
      // Three.js r187 always creates the WebGL context with alpha: true, even
      // when WebGLRenderer is constructed with alpha: false. antialias and
      // powerPreference are the attributes the earlier getContext probe changed.
      assert.equal(attrs.alpha, true);
      assert.equal(attrs.antialias, true);
      assert.equal(attrs.powerPreference, "high-performance");
      assert.equal(attrs.lost, false);
      assert.equal(canvasCount, 1);
      assert.equal(designCount, "2");
      await page.getByTestId("close-viewer").click();
      await page.waitForSelector('[data-testid="terrain-viewer"]', { state: "detached", timeout: 15_000 });
      const remaining = await page.getByTestId("terrain-canvas").count();
      assert.equal(remaining, 0);
    }

    const rootHtmlLen = await page.evaluate(() => {
      const root = globalThis as unknown as { document: { getElementById: (id: string) => { innerHTML: string } | null } };
      return root.document.getElementById("root")?.innerHTML.length ?? 0;
    });
    assert.equal(pageErrors.some((text) => /precision|WebGLRenderer/i.test(text)), false, pageErrors.join("\n"));
    assert.ok(rootHtmlLen > 0, "React unmounted the viewer");
  } finally {
    if (app !== undefined) await app.close();
    await server.close();
    fs.rmSync(isolated, { recursive: true, force: true });
  }
});
