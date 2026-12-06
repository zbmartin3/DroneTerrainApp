import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { downNodeOdm } from "../../pipeline/src/index.ts";
import { JOBS_DIR } from "../../pipeline/src/paths.ts";
import { IPC } from "../shared/channels.ts";
import type { AppSnapshot } from "../shared/types.ts";
import { AppController } from "./controller.ts";
import {
  EXPORT_OVERWRITE_BUTTONS,
  EXPORT_OVERWRITE_CANCEL_INDEX,
  exportOverwriteConfirmed,
} from "./export-job.ts";
import { validateIpc } from "./ipc-validate.ts";
import { isHeadless } from "./launch-mode.ts";
import { registerTerrainProtocol, registerTerrainScheme } from "./terrain-protocol.ts";
import { isTrustedRendererUrl } from "./trusted-sender.ts";
import { appDataDir } from "./workspace.ts";

registerTerrainScheme();

const userData = appDataDir();
fs.mkdirSync(userData, { recursive: true });
app.setName("DroneTerrainApp");
app.setPath("userData", userData);
app.setPath("sessionData", path.join(userData, "session"));
app.setPath("crashDumps", path.join(userData, "crashes"));
app.setAppLogsPath(path.join(userData, "logs"));

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const preloadPath = path.resolve(currentDir, "../dist/preload.cjs");
const rendererIndex = path.resolve(currentDir, "../dist/renderer/index.html");

function broadcast(snapshot: AppSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IPC.state, snapshot);
  }
}

async function pickExportDirectory(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: "Choose a folder for the terrain export",
    buttonLabel: "Export here",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0] ?? null;
}

async function confirmOverwrite(): Promise<boolean> {
  if (isHeadless()) return false;
  const result = await dialog.showMessageBox({
    type: "warning",
    buttons: [...EXPORT_OVERWRITE_BUTTONS],
    defaultId: EXPORT_OVERWRITE_CANCEL_INDEX,
    cancelId: EXPORT_OVERWRITE_CANCEL_INDEX,
    title: "Replace existing files?",
    message: "This folder already has a terrain model or an orthomosaic.",
    detail: "Cancel leaves those files as they are.",
    noLink: true,
  });
  return exportOverwriteConfirmed(result.response);
}

async function pickDirectory(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: "Choose a folder of drone photos",
    properties: ["openDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0] ?? null;
}

function createWindow(): BrowserWindow {
  const headless = isHeadless();
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    show: !headless,
    skipTaskbar: headless,
    paintWhenInitiallyHidden: true,
    title: "DroneTerrainApp",
    backgroundColor: "#1c1915",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("did-fail-load", (_event, code, description) => {
    console.error(`m2-load-failed ${code} ${description}`);
  });
  return window;
}

const controller = new AppController(broadcast, pickDirectory, pickExportDirectory, confirmOverwrite);

function assertTrusted(event: IpcMainInvokeEvent): void {
  const owner = BrowserWindow.fromWebContents(event.sender);
  if (owner === null) {
    console.error("m3-rejected-sender no-window");
    throw new Error("Rejected a request from an unknown window.");
  }
  const frame = event.senderFrame;
  if (frame !== null && frame !== event.sender.mainFrame) {
    console.error(`m3-rejected-sender subframe ${frame.url}`);
    throw new Error("Rejected a request from an unknown window.");
  }
  const url = frame !== null && frame.url.length > 0 ? frame.url : event.sender.getURL();
  if (!isTrustedRendererUrl(url, process.env.VITE_DEV_SERVER_URL, rendererIndex)) {
    console.error(`m3-rejected-sender ${url}`);
    throw new Error("Rejected a request from an unknown window.");
  }
}

function trustedHandle(channel: string, run: (payload: unknown) => unknown): void {
  ipcMain.handle(channel, (event, payload: unknown) => {
    assertTrusted(event);
    const decision = validateIpc(channel, payload, controller.getSnapshot());
    if (!decision.ok) throw new Error(decision.message);
    return run(payload);
  });
}

function registerIpc(): void {
  trustedHandle(IPC.getState, () => controller.getSnapshot());
  trustedHandle(IPC.pickFolder, () => controller.pickFolder());
  trustedHandle(IPC.setPreset, (payload) => controller.setPreset(payload));
  trustedHandle(IPC.startJob, () => controller.startJob());
  trustedHandle(IPC.cancelJob, () => controller.cancel());
  trustedHandle(IPC.retry, () => controller.retry());
  trustedHandle(IPC.listJobs, (payload) => controller.listJobs(payload));
  trustedHandle(IPC.readJob, (payload) => controller.readJob(payload));
  trustedHandle(IPC.exportJob, (payload) => controller.exportJob(payload));
  trustedHandle(IPC.engineStatus, (payload) => controller.engineStatus(payload));
}

let shuttingDown = false;

app.on("before-quit", (event) => {
  if (shuttingDown) return;
  event.preventDefault();
  shuttingDown = true;
  if (process.env.DRONE_TERRAIN_VIEWER_ONLY === "1") {
    app.exit(0);
    return;
  }
  void downNodeOdm()
    .catch((error: unknown) => {
      console.error(error);
    })
    .finally(() => {
      app.exit(0);
    });
});

void app.whenReady().then(async () => {
  if (isHeadless() && process.platform === "darwin" && app.dock) {
    app.dock.hide();
  }
  registerTerrainProtocol(JOBS_DIR);
  registerIpc();
  console.log(`m3-user-data ${app.getPath("userData")}`);
  const window = createWindow();
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl !== undefined && devUrl.length > 0) await window.loadURL(devUrl);
  else await window.loadFile(rendererIndex);
  console.log("m2-window-loaded");
  void controller.boot();
  app.on("activate", () => {
    if (!isHeadless() && BrowserWindow.getAllWindows().length === 0) {
      const next = createWindow();
      const url = process.env.VITE_DEV_SERVER_URL;
      if (url !== undefined && url.length > 0) void next.loadURL(url);
      else void next.loadFile(rendererIndex);
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
