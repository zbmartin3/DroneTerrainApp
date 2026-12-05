import type { DroneTerrainApi } from "../shared/types.ts";

declare global {
  interface Window {
    droneTerrain: DroneTerrainApi;
  }
}

export {};
