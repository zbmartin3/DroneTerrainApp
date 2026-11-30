import { contextBridge } from "electron";

contextBridge.exposeInMainWorld("droneTerrain", {
  milestone: "m0",
});
