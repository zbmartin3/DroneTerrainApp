import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { _electron as electron } from "playwright";

import { workspaceRoot } from "../electron/workspace.ts";

const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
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
  const shot = path.join(evidenceDir, "slice1-fast-preview.png");
  await page.screenshot({ path: shot });
  fs.appendFileSync(logPath, `probe status=${status} load-ms=${loadMs} stall-ms=${stallMs} shot=${shot}\n`);
  console.log(`probe status=${status} load-ms=${loadMs} stall-ms=${stallMs}`);
} finally {
  await app.close();
}
