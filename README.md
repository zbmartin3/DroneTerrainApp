# DroneTerrainApp

Standalone macOS drone-to-3D terrain app (Electron + React + TypeScript + Three.js) wrapping local NodeODM in OrbStack.

## M0 workspace

Git checkout for the private repo `zbmartin3/DroneTerrainApp`. Locked product rules live in `ARCHITECTURE.md` and `CONTRACT.json` at this repo root. Do not change `CONTRACT.json` without Terrain-Coordinator sign-off.

This branch is an empty compiling shell:

- `app/` — Electron main, preload, and a React + TypeScript renderer placeholder
- `pipeline/` — package home for the photogrammetry pipeline
- `tests/` — placeholder for the QA harness

Not in this shell: NodeODM lifecycle, Compose, EXIF preflight, the native folder picker, the IPC job bridge, and the Three.js viewer.

Photos stay in `fixtures/` outside git. Job output stays in `runtime/`. Installers stay in `builds/`. Logs stay in `logs/`.
