# DroneTerrainApp

Standalone macOS drone-to-3D terrain app (Electron + React + TypeScript + Three.js) wrapping local NodeODM in OrbStack.

## M2 shell

Git checkout for the private repo `zbmartin3/DroneTerrainApp`. Locked product rules live in `ARCHITECTURE.md` and `CONTRACT.json` at this repo root. Do not change `CONTRACT.json` without Terrain-Coordinator sign-off.

From this directory:

```bash
npm install
npm run dev
```

That builds the preload, starts the renderer, and opens the Electron window. `npm run build` typechecks and bundles the renderer. `npm test` runs the IPC and job-state unit tests. `npm run test:harness` runs the pipeline harness. `npm run e2e` launches the app headless against `fixtures/dev_sample` when `DRONE_TERRAIN_HEADLESS=1` is set by the test.

Photos stay in `fixtures/` outside git. Job output stays in `runtime/`. Installers stay in `builds/`. Logs stay in `logs/`. The 3D viewer opens a finished model with orbit, relief lighting, and a north marker. Measurement, wireframe, and export follow in the same milestone.
