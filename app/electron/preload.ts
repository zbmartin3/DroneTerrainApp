import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

import { IPC } from "../shared/channels.ts";
import type { AppSnapshot, DroneTerrainApi, JobPreset } from "../shared/types.ts";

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
};

contextBridge.exposeInMainWorld("droneTerrain", api);
