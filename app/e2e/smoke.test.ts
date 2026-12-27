import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { _electron as electron, type ElectronApplication, type Page } from "playwright";

import { downNodeOdm } from "../../pipeline/src/index.ts";
import { resolveTool, withFinderToolPath } from "../../pipeline/src/tool-path.ts";
import { workspaceRoot } from "../electron/workspace.ts";

const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const evidenceDir = path.join(workspaceRoot(), "logs", "m2");

function logLine(line: string): void {
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.appendFileSync(path.join(evidenceDir, "e2e-run.log"), `${new Date().toISOString()} ${line}\n`);
}

async function shot(page: Page, name: string): Promise<void> {
  const file = path.join(evidenceDir, name);
  await page.screenshot({ path: file });
  logLine(`screenshot ${name}`);
}

async function screen(page: Page): Promise<string> {
  return (await page.locator("[data-screen]").getAttribute("data-screen")) ?? "";
}

async function waitForScreen(page: Page, phase: string, timeout: number): Promise<void> {
  await page.waitForSelector(`[data-screen="${phase}"]`, { timeout });
  logLine(`screen ${phase}`);
}

async function chooseFolder(app: ElectronApplication, page: Page, folder: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen: string) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] });
  }, folder);
  await page.getByTestId("pick-folder").click();
}

test("fast preview of dev_sample reaches complete", { timeout: 900_000 }, async () => {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const emptyFolder = path.join(evidenceDir, "empty-folder");
  fs.mkdirSync(emptyFolder, { recursive: true });
  const fixture = path.join(workspaceRoot(), "fixtures", "dev_sample");
  assert.equal(fs.existsSync(fixture), true, "fixtures/dev_sample is missing");

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.DRONE_TERRAIN_HEADLESS = "1";
  delete env.VITE_DEV_SERVER_URL;
  delete env.ELECTRON_RUN_AS_NODE;

  let app: ElectronApplication | null = null;
  try {
    app = await electron.launch({
      executablePath: electronPath,
      args: [path.join(repoRoot, "app/electron/bootstrap.cjs")],
      cwd: repoRoot,
      env,
      timeout: 120_000,
    });
    const stdout = app.process().stdout;
    const stderr = app.process().stderr;
    stdout?.on("data", (chunk: Buffer) => fs.appendFileSync(path.join(evidenceDir, "e2e-run.log"), chunk));
    stderr?.on("data", (chunk: Buffer) => fs.appendFileSync(path.join(evidenceDir, "e2e-run.log"), chunk));

    const page = await app.firstWindow();
    await page.waitForSelector(
      '[data-screen="checking_orbstack"], [data-screen="starting_orbstack"], [data-screen="starting_container"]',
      { timeout: 30_000 },
    );
    logLine(`orbstack-check ${await screen(page)}`);
    await shot(page, "01-orbstack-check.png");

    await waitForScreen(page, "ready", 240_000);
    await chooseFolder(app, page, emptyFolder);
    await waitForScreen(page, "failed", 60_000);
    assert.match(await page.getByTestId("error-detail").innerText(), /no JPEG photos/i);
    await shot(page, "05-error.png");

    await chooseFolder(app, page, fixture);
    await waitForScreen(page, "ready", 120_000);
    await page.getByTestId("image-count").waitFor({ timeout: 120_000 });
    assert.equal(await page.getByTestId("image-count").innerText(), "20");
    assert.equal(await page.getByTestId("valid-gps-count").innerText(), "20");
    assert.equal(await page.getByTestId("pass-flag").innerText(), "Pass");
    assert.ok((await page.locator("[data-testid=plot] circle").count()) >= 2);
    await shot(page, "02-picker-preflight.png");
    await page.getByTestId("preset-high_detail").click();
    await page.locator("[data-testid=preset-high_detail]:checked").waitFor({ timeout: 10_000 });
    assert.match(await page.getByTestId("time-estimate").innerText(), /3 minutes/);
    await page.getByTestId("preset-fast_preview").click();
    await page.locator("[data-testid=preset-fast_preview]:checked").waitFor({ timeout: 10_000 });
    assert.match(await page.getByTestId("time-estimate").innerText(), /1 minute/);

    await page.getByTestId("start-job").click();
    await waitForScreen(page, "running", 240_000);
    await page.getByRole("heading", { name: /Processing photos|Queued|Finishing/ }).waitFor({ timeout: 180_000 });
    await shot(page, "03-running.png");

    await page.getByTestId("cancel-job").click();
    await waitForScreen(page, "canceled", 180_000);
    assert.match(await page.getByTestId("canceled-detail").innerText(), /canceled/i);
    await shot(page, "04-canceled.png");

    await page.getByTestId("start-job").click();
    await waitForScreen(page, "complete", 720_000);
    const modelPath = await page.getByTestId("summary-model-path").innerText();
    assert.match(modelPath, /model\.glb$/);
    assert.match(await page.getByTestId("summary-gsd").innerText(), /cm/);
    assert.match(await page.getByTestId("summary-seconds").innerText(), /s/);
    assert.match(await page.getByTestId("summary-bounds").innerText(), /X /);
    assert.equal(await page.getByTestId("open-viewer").isDisabled(), false);
    await shot(page, "06-complete.png");
    logLine(`complete ${modelPath}`);
  } finally {
    if (app) await app.close();
    try {
      await downNodeOdm();
    } catch (error) {
      logLine(`down-error ${error instanceof Error ? error.message : String(error)}`);
    }
    const dockerEnv = withFinderToolPath();
    const listed = execFileSync(resolveTool("docker", dockerEnv), ["ps", "-a", "--format", "{{.Names}} {{.Status}}"], {
      encoding: "utf8",
      env: dockerEnv,
    });
    logLine(`docker-ps ${listed.trim() || "(empty)"}`);
    assert.equal(/nodeodm/i.test(listed), false);
  }
});
