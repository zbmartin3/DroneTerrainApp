import { app, BrowserWindow, dialog, ipcMain } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { downNodeOdm } from "../../pipeline/src/index.ts";
import { IPC } from "../shared/channels.ts";
import type { AppSnapshot } from "../shared/types.ts";
import { AppController } from "./controller.ts";
import { isHeadless } from "./launch-mode.ts";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const preloadPath = path.resolve(currentDir, "../dist/preload.cjs");
const rendererIndex = path.resolve(currentDir, "../dist/renderer/index.html");

function broadcast(snapshot: AppSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IPC.state, snapshot);
  }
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

const controller = new AppController(broadcast, pickDirectory);

function registerIpc(): void {
  ipcMain.handle(IPC.getState, () => controller.getSnapshot());
  ipcMain.handle(IPC.pickFolder, () => controller.pickFolder());
  ipcMain.handle(IPC.setPreset, (_event, payload: unknown) => controller.setPreset(payload));
  ipcMain.handle(IPC.startJob, () => controller.startJob());
  ipcMain.handle(IPC.cancelJob, () => controller.cancel());
  ipcMain.handle(IPC.retry, () => controller.retry());
}

let shuttingDown = false;

app.on("before-quit", (event) => {
  if (shuttingDown) return;
  event.preventDefault();
  shuttingDown = true;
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
  registerIpc();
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
