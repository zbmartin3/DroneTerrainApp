import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";

import { workspaceRoot } from "../electron/workspace.ts";

const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const evidenceDir = path.join(workspaceRoot(), "logs", "m3");
const jobId = process.env.DRONE_TERRAIN_PROBE_JOB ?? "161249e0-cc11-40b9-9541-13a1976becec";

fs.mkdirSync(evidenceDir, { recursive: true });

const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined) env[key] = value;
}
env.DRONE_TERRAIN_HEADLESS = "1";
env.DRONE_TERRAIN_VIEWER_ONLY = "1";
delete env.VITE_DEV_SERVER_URL;
delete env.ELECTRON_RUN_AS_NODE;

const app = await electron.launch({
  executablePath: electronPath,
  args: [path.join(repoRoot, "app/electron/bootstrap.cjs")],
  cwd: repoRoot,
  env,
  timeout: 120_000,
});

const logPath = path.join(evidenceDir, "probe.log");
const stdout = app.process().stdout;
const stderr = app.process().stderr;
stdout?.on("data", (chunk: Buffer) => fs.appendFileSync(logPath, chunk));
stderr?.on("data", (chunk: Buffer) => fs.appendFileSync(logPath, chunk));

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-screen="ready"]', { timeout: 30_000 });
  await page.getByTestId("open-saved-models").click();
  await page.locator(`[data-testid="saved-job"][data-job-id="${jobId}"]`).click();
  await page.waitForSelector('[data-testid="terrain-viewer"][data-viewer-status="ready"]', { timeout: 90_000 });
  const status = await page.getByTestId("terrain-viewer").getAttribute("data-viewer-status");
  const loadMs = await page.getByTestId("terrain-viewer").getAttribute("data-load-ms");
  const stallMs = await page.getByTestId("terrain-viewer").getAttribute("data-max-stall-ms");
  const tag = jobId.slice(0, 8);
  const shot = path.join(evidenceDir, `${tag}-textured.png`);
  await page.screenshot({ path: shot });
  await page.evaluate(() => {
    const root = globalThis as unknown as {
      document: { querySelector: (selector: string) => { value: string; dispatchEvent: (event: unknown) => void } | null };
      Event: new (type: string, init: { bubbles: boolean }) => unknown;
      HTMLInputElement: { prototype: object };
      Object: { getOwnPropertyDescriptor: (target: object, key: string) => { set?: (this: object, value: string) => void } | undefined };
    };
    const input = root.document.querySelector("[data-testid=exaggeration]");
    if (!input) return;
    const setter = root.Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "3");
    input.dispatchEvent(new root.Event("input", { bubbles: true }));
    input.dispatchEvent(new root.Event("change", { bubbles: true }));
  });
  await page.waitForFunction(() => {
    const root = globalThis as unknown as {
      document: { querySelector: (selector: string) => { getAttribute: (name: string) => string | null } | null };
    };
    return root.document.querySelector("[data-testid=terrain-viewer]")?.getAttribute("data-exaggeration") === "3.0";
  });
  await page.screenshot({ path: path.join(evidenceDir, `${tag}-exaggeration.png`) });
  await page.getByTestId("wireframe-toggle").click();
  await page.waitForFunction(() => {
    const root = globalThis as unknown as {
      document: { querySelector: (selector: string) => { getAttribute: (name: string) => string | null } | null };
    };
    return root.document.querySelector("[data-testid=terrain-viewer]")?.getAttribute("data-wireframe") === "on";
  });
  await page.screenshot({ path: path.join(evidenceDir, `${tag}-wireframe.png`) });
  await page.getByTestId("measure-toggle").click();
  const canvas = page.getByTestId("terrain-canvas");
  const box = await canvas.boundingBox();
  if (box) {
    await canvas.click({ position: { x: box.width * 0.42, y: box.height * 0.58 } });
    await canvas.click({ position: { x: box.width * 0.66, y: box.height * 0.5 } });
  }
  await page.waitForTimeout(300);
  const readout = await page.getByTestId("measure-readout").innerText();
  await page.screenshot({ path: path.join(evidenceDir, `${tag}-measure.png`) });
  fs.appendFileSync(logPath, `probe status=${status} load-ms=${loadMs} stall-ms=${stallMs} readout=${readout}\n`);
  console.log(`probe status=${status} load-ms=${loadMs} stall-ms=${stallMs} readout=${readout}`);
} finally {
  await app.close();
}
