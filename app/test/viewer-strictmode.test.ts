import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";
import { createServer } from "vite";

import { buildPreload } from "../scripts/bundle.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const jobId = "bea5773e-c945-48b2-bed7-3ac20c7088e2";
const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;

test("dev StrictMode remount opens the saved job without losing the WebGL canvas", { timeout: 180_000 }, async () => {
  await buildPreload();
  const server = await createServer({ configFile: path.join(repoRoot, "app/vite.config.ts") });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0];
  if (url === undefined) {
    await server.close();
    throw new Error("The renderer server did not report a local URL.");
  }

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.VITE_DEV_SERVER_URL = url;
  env.DRONE_TERRAIN_HEADLESS = "1";
  env.DRONE_TERRAIN_VIEWER_ONLY = "1";
  delete env.ELECTRON_RUN_AS_NODE;

  const app = await electron.launch({
    executablePath: electronPath,
    args: [path.join(repoRoot, "app/electron/bootstrap.cjs")],
    cwd: repoRoot,
    env,
    timeout: 120_000,
  });

  const pageErrors: string[] = [];
  try {
    const page = await app.firstWindow();
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    await page.waitForSelector('[data-testid="open-saved-models"]', { timeout: 60_000 });
    await page.getByTestId("open-saved-models").click();
    await page.waitForSelector(`[data-testid="saved-job"][data-job-id="${jobId}"]`, { timeout: 15_000 });
    await page.locator(`[data-testid="saved-job"][data-job-id="${jobId}"]`).click();
    await page.waitForSelector('[data-testid="terrain-viewer"][data-viewer-status="ready"]', { timeout: 120_000 });
    const rootHtmlLen = await page.evaluate(() => {
      const root = globalThis as unknown as { document: { getElementById: (id: string) => { innerHTML: string } | null } };
      return root.document.getElementById("root")?.innerHTML.length ?? 0;
    });
    const designCount = await page.getByTestId("terrain-viewer").getAttribute("data-design-count");
    const canvasCount = await page.getByTestId("terrain-canvas").count();
    assert.equal(pageErrors.some((text) => /precision|WebGLRenderer/i.test(text)), false, pageErrors.join("\n"));
    assert.ok(rootHtmlLen > 0, "React unmounted the viewer");
    assert.equal(canvasCount, 1);
    assert.equal(designCount, "2");
  } finally {
    await app.close();
    await server.close();
  }
});
