import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, type MessageBoxOptions, type OpenDialogOptions } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { downNodeOdmIfSafe } from "../../pipeline/src/index.ts";
import { createQuitGate } from "./nodeodm-quit.ts";
import { IPC } from "../shared/channels.ts";
import type { AppSnapshot } from "../shared/types.ts";
import { APP_PAGE_URL } from "./app-files.ts";
import { registerAppProtocol } from "./app-protocol.ts";
import { confirmTarget, createDialogGate } from "./confirm-dialog.ts";
import { AppController } from "./controller.ts";
import {
  EXPORT_OVERWRITE_BUTTONS,
  EXPORT_OVERWRITE_CANCEL_INDEX,
  exportOverwriteConfirmed,
} from "./export-job.ts";
import { installFileLoadGuard } from "./file-guard.ts";
import { validateIpc } from "./ipc-validate.ts";
import { DELETE_JOB_BUTTONS, DELETE_JOB_CANCEL_INDEX, deleteJobConfirmed } from "./job-library.ts";
import { isHeadless } from "./launch-mode.ts";
import { memoryLogLine, type ProcessMemory } from "./process-memory.ts";
import { registerTerrainProtocol, registerTerrainScheme } from "./terrain-protocol.ts";
import { isTrustedRendererUrl } from "./trusted-sender.ts";
import { appDataDir, jobsDir, workspaceRoot } from "./workspace.ts";

if (process.env.DRONE_TERRAIN_HEADLESS === "1") {
  dialog.showErrorBox = (title, content) => {
    console.error("suppressed-dialog");
    console.error(title);
    console.error(content);
  };
  if (process.platform === "darwin" && app.dock) app.dock.hide();
  if (process.platform === "darwin") app.setActivationPolicy("accessory");
}

registerTerrainScheme();

const userData = appDataDir();
fs.mkdirSync(userData, { recursive: true });
app.setName("DroneTerrainApp");
app.setPath("userData", userData);
app.setPath("sessionData", path.join(userData, "session"));
app.setPath("crashDumps", path.join(userData, "crashes"));
app.setAppLogsPath(path.join(userData, "logs"));

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/** Dev runs from app/electron. The packaged bundle runs from app/dist, beside these files. */
function assetPath(...parts: string[]): string {
  const beside = path.join(currentDir, ...parts);
  if (fs.existsSync(beside)) return beside;
  return path.resolve(currentDir, "../dist", ...parts);
}

const preloadPath = assetPath("preload.cjs");
const rendererIndex = assetPath("renderer", "index.html");
const confirmGate = createDialogGate();

function broadcast(snapshot: AppSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IPC.state, snapshot);
  }
}

function parentWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
}

async function showOpen(options: OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }> {
  const target = confirmTarget(parentWindow());
  if (target.kind === "window") return dialog.showOpenDialog(target.parent, options);
  return dialog.showOpenDialog(options);
}

async function showConfirm(options: MessageBoxOptions): Promise<number> {
  const target = confirmTarget(parentWindow());
  const result = target.kind === "window" ? await dialog.showMessageBox(target.parent, options) : await dialog.showMessageBox(options);
  return result.response;
}

async function pickExportDirectory(): Promise<string | null> {
  // A second Export click while a confirm sheet is open must not open another dialog.
  if (confirmGate.busy()) return null;
  const result = await showOpen({
    title: "Choose a folder for the terrain export",
    buttonLabel: "Export here",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0] ?? null;
}

async function confirmOverwrite(): Promise<boolean> {
  if (isHeadless()) return false;
  // Cancel is defaultId and cancelId, so Return does not confirm. A second click
  // while this sheet is open does not queue another sheet.
  return confirmGate.exclusive(async () => {
    const response = await showConfirm({
      type: "warning",
      buttons: [...EXPORT_OVERWRITE_BUTTONS],
      defaultId: EXPORT_OVERWRITE_CANCEL_INDEX,
      cancelId: EXPORT_OVERWRITE_CANCEL_INDEX,
      title: "Replace existing files?",
      message: "This folder already has a terrain model or an orthomosaic.",
      detail: "Cancel leaves those files as they are.",
      noLink: true,
    });
    return exportOverwriteConfirmed(response);
  }, false);
}

async function confirmDelete(): Promise<boolean> {
  if (isHeadless()) return false;
  return confirmGate.exclusive(async () => {
    const response = await showConfirm({
      type: "warning",
      buttons: [...DELETE_JOB_BUTTONS],
      defaultId: DELETE_JOB_CANCEL_INDEX,
      cancelId: DELETE_JOB_CANCEL_INDEX,
      title: "Delete this saved model?",
      message: "Delete this saved terrain model?",
      detail: "Cancel keeps the model. Delete removes only this job folder.",
      noLink: true,
    });
    return deleteJobConfirmed(response);
  }, false);
}

async function pickDirectory(): Promise<string | null> {
  const result = await showOpen({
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
  window.webContents.on("will-navigate", (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl !== undefined && devUrl.length > 0 && url.startsWith(devUrl)) return;
    if (url === APP_PAGE_URL) return;
    event.preventDefault();
  });
  window.webContents.on("did-fail-load", (_event, code, description) => {
    console.error(`m2-load-failed ${code} ${description}`);
  });
  return window;
}

const controller = new AppController(broadcast, pickDirectory, pickExportDirectory, confirmOverwrite, confirmDelete);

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
  trustedHandle(IPC.deleteJob, (payload) => controller.deleteJob(payload));
  trustedHandle(IPC.exportJob, (payload) => controller.exportJob(payload));
  trustedHandle(IPC.engineStatus, (payload) => controller.engineStatus(payload));
  trustedHandle(IPC.loadDesignOverlay, (payload) => controller.loadDesignOverlay(payload));
  trustedHandle(IPC.saveDesignOverlay, (payload) => controller.saveDesignOverlay(payload));
  trustedHandle(IPC.logMemory, (payload) => {
    if (payload === "high_detail") {
      const metrics: ProcessMemory[] = app.getAppMetrics().map((metric) => ({
        type: metric.type,
        workingSetKb: metric.memory.workingSetSize,
      }));
      console.log(memoryLogLine("high_detail", metrics));
    }
    return { ok: true as const };
  });
}

const quitGate = createQuitGate({
  viewerOnly: process.env.DRONE_TERRAIN_VIEWER_ONLY === "1",
  shutdown: () => downNodeOdmIfSafe({ localJobActive: () => controller.isJobActive() }),
  exit: () => app.exit(0),
});

app.on("before-quit", (event) => {
  event.preventDefault();
  if (quitGate.started()) return;
  void quitGate.begin();
});

void app.whenReady().then(async () => {
  if (isHeadless() && process.platform === "darwin" && app.dock) {
    app.dock.hide();
  }
  registerTerrainProtocol(jobsDir());
  registerAppProtocol(path.dirname(rendererIndex));
  installFileLoadGuard(path.dirname(rendererIndex));
  registerIpc();
  console.log(`m3-user-data ${app.getPath("userData")}`);
  console.log(`m4-workspace ${workspaceRoot()}`);
  const window = createWindow();
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl !== undefined && devUrl.length > 0) await window.loadURL(devUrl);
  else await window.loadURL(APP_PAGE_URL);
  console.log("m2-window-loaded");
  void controller.boot();
  app.on("activate", () => {
    if (!isHeadless() && BrowserWindow.getAllWindows().length === 0) {
      const next = createWindow();
      const url = process.env.VITE_DEV_SERVER_URL;
      if (url !== undefined && url.length > 0) void next.loadURL(url);
      else void next.loadURL(APP_PAGE_URL);
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
