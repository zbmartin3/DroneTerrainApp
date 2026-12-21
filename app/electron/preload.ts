import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

import { IPC } from "../shared/channels.ts";
import type { DesignOverlay } from "../shared/design-overlay.ts";
import type { AppSnapshot, DroneTerrainApi, JobPreset, SavedJob, ViewerJob } from "../shared/types.ts";

const api: DroneTerrainApi = {
  getState: () => ipcRenderer.invoke(IPC.getState) as Promise<AppSnapshot>,
  onState: (listener) => {
    const wrapped = (_event: IpcRendererEvent, snapshot: AppSnapshot): void => {
      listener(snapshot);
    };
    ipcRenderer.on(IPC.state, wrapped);
    return () => {
      ipcRenderer.removeListener(IPC.state, wrapped);
    };
  },
  pickFolder: () => ipcRenderer.invoke(IPC.pickFolder),
  setPreset: (preset: JobPreset) => ipcRenderer.invoke(IPC.setPreset, preset),
  startJob: () => ipcRenderer.invoke(IPC.startJob),
  cancelJob: () => ipcRenderer.invoke(IPC.cancelJob),
  retry: () => ipcRenderer.invoke(IPC.retry),
  listJobs: () => ipcRenderer.invoke(IPC.listJobs) as Promise<{ ok: true; jobs: SavedJob[] } | { ok: false; message: string }>,
  readJob: (jobId: string) =>
    ipcRenderer.invoke(IPC.readJob, jobId) as Promise<{ ok: true; job: ViewerJob } | { ok: false; message: string }>,
  deleteJob: (jobId: string) =>
    ipcRenderer.invoke(IPC.deleteJob, jobId) as Promise<{ ok: true; message: string } | { ok: false; message: string }>,
  exportJob: (jobId: string) =>
    ipcRenderer.invoke(IPC.exportJob, jobId) as Promise<{ ok: true; message: string } | { ok: false; message: string }>,
  engineStatus: () => ipcRenderer.invoke(IPC.engineStatus) as Promise<{ ok: true; label: string } | { ok: false; message: string }>,
  logViewerMemory: (preset: JobPreset) =>
    ipcRenderer.invoke(IPC.logMemory, preset) as Promise<{ ok: true } | { ok: false; message: string }>,
  loadDesignOverlay: (jobId: string) =>
    ipcRenderer.invoke(IPC.loadDesignOverlay, jobId) as Promise<
      { ok: true; overlay: DesignOverlay; warning: string | null } | { ok: false; message: string }
    >,
  saveDesignOverlay: (jobId: string, overlay: DesignOverlay) =>
    ipcRenderer.invoke(IPC.saveDesignOverlay, { jobId, overlay }) as Promise<{ ok: true } | { ok: false; message: string }>,
};

contextBridge.exposeInMainWorld("droneTerrain", api);
