# DroneTerrainApp — Architecture (M0 lock)

Locked by Terrain-Coordinator on 29 Nov 2026, 7:21 PM ET.
Companion contract: `CONTRACT.json`. Any CONTRACT.json change needs Coordinator sign-off before merge.
Application code is not authored in Grok Bot. All code, builds, and tests run on the Cursor Self-Hosted Machine worker on Zach’s MacBook Pro, as PRs against `main`.

## 1. Product

Standalone macOS `.app` (Electron + React + TypeScript + Three.js). User picks a local folder of nadir/grid drone JPEGs. App validates EXIF GPS and grid overlap, stitches a textured 3D terrain mesh with OpenDroneMap NodeODM (`opendronemap/nodeodm:3.6.2`) running locally in OrbStack, and lets the user inspect and measure the mesh in-app.

## 2. Hard architecture rules

1. Zero-terminal UX. Double-click the `.app`. Electron main verifies OrbStack is running and starts or connects to the local `nodeodm:3.6.2` container. No manual CLI for the user.
2. Zero-copy ingestion. Native folder picker supplies an absolute local path. Never HTTP-upload or duplicate JPEGs.
3. Never write photogrammetry from scratch. Wrap NodeODM via PyODM or the NodeODM HTTP API.
4. Linux containers on macOS are CPU-only (no Metal GPU passthrough). Tune for Apple M5 Pro, 18-core, 64 GB. OrbStack VM ceiling target 40–48 GB. **M0 decision: `memory_mib=40960` (applied, docker reports ~39.2 GiB).** Raise toward 48 GiB at M4 only if 100+ photo jobs need it and the Mac stays responsive.
5. Always pass `gltf: true` so each job emits a self-contained `.glb`.
6. Clean seam. Pipeline owns: absolute folder path → EXIF preflight → NodeODM orchestration → centered Y-up `.glb` + `metadata.json`. Electron / Three.js consume that as a black box and must not hardcode NodeODM flags.

## 3. Workspace (hard)

Root: `/Users/zmartin/Documents/DroneTerrainApp/` (name locked by Zach 29 Nov 2026).

| Path | Purpose |
|---|---|
| `repo/` | Git repository. Electron app, pipeline, Compose, tests, this file, `CONTRACT.json`. |
| `fixtures/dev_sample/` | 15–20 real grid photos. **M0: 20× `DJI_0035.JPG`–`DJI_0054.JPG`, all 20 have EXIF GPS.** Outside git. |
| `fixtures/scale_flight/` | 100+ photo flight for M4. Outside git. Empty at M0. |
| `runtime/` | Bind mounts only. Never Docker named volumes for job data. `runtime/jobs/<job_id>/model.glb`, `metadata.json`, `orthomosaic.tif`. Job history lives here. |
| `builds/` | Electron Builder `.app` / `.dmg`. |
| `logs/` | Pipeline logs, memory telemetry, Validator QA screenshots (`logs/qa/`). Coordinator ops logs may also appear here; do not commit them. |

Never write project files outside this root except OrbStack image storage and system package caches.
Never commit JPEGs, `.glb`, `.dmg`/`.app`, `runtime/`, or `fixtures/` to git.

## 4. Execution and git

- Cursor Self-Hosted worker name (exact): `Zachs MacBook Pro`. Workspace: `repo/`; project root is also exposed so `fixtures/`, `runtime/`, `logs/`, `builds/` are reachable.
- GitHub: `https://github.com/zbmartin3/DroneTerrainApp` (private). `main` exists with GitHub’s auto README only.
- Every Cursor task uses its own `feat/...` or `fix/...` branch and opens a PR against `main`. No direct pushes to `main`.
- Terrain-Pipeline-Eng and Terrain-Lead-Dev never dispatch concurrent Cursor edits to the same branch or overlapping core files.
- Only Terrain-Coordinator merges to `main`, and only after Terrain-Validator posts PASS backed by real local drone data.
- If specialists loop twice on the same issue, Coordinator decides, logs the decision in this file, and unblocks.

Suggested layout under `repo/` (Lead-Dev may adjust names; do not move the architectural seam):

- `app/` — Electron main, preload, React+TS renderer, Three.js viewer (Lead-Dev)
- `pipeline/` — preflight, NodeODM client, compose/lifecycle, glb normalize (Pipeline-Eng)
- `tests/` / QA harness (Validator)
- `ARCHITECTURE.md`, `CONTRACT.json` at repo root

## 5. Contract summary

See `CONTRACT.json`. Input is an absolute local folder of `.jpg`/`.jpeg`, zero copy.

`preflight.json`: `source_dir`, `image_count`, `valid_gps_count`, `bounding_box_wgs84`, `footprint_points[]`, `estimated_overlap_pct`, `warnings[]`, `pass`.

Job output in `runtime/jobs/<job_id>/`:

- `model.glb` — valid glTF 2.0, Y-up, centered at `[0,0,0]`
- `metadata.json` — `job_id`, `source_dir`, `preset`, `crs`, `origin_offset_xyz`, `bounds_meters`, `gsd_cm`, `processing_seconds`, `model_path`, `orthomosaic_path`
- `orthomosaic.tif`

**M0 decision:** if a job produces no orthomosaic, `orthomosaic_path` is JSON `null`. Do not use an empty string.

Presets: `fast_preview` and `high_detail`.

## 6. Host facts locked at M0 (29 Nov 2026, verified on the Mac)

- Apple M5 Pro, 18-core, 64 GB, arm64, macOS 27.2.1
- OrbStack 2.2.5 (21124) installed from official dmg; docker context `orbstack`; VM 18 CPU / 40 GiB
- Cursor.app 3.32.10. Cursor Agent CLI logged in. My Machines worker running.
- Homebrew, Docker Desktop, and `gh` were not present. Do not require them.
- NodeODM image is not pulled at M0. Pull/lifecycle is M1 (Pipeline-Eng).

## 7. Milestones

- **M0** Workspace and contract lock. This file + `CONTRACT.json`. Lead-Dev: git remote in `repo/`, monorepo scaffold, `.gitignore`. Pipeline-Eng: `metadata.json` shape realization + bind-mount Compose. Validator: verify `fixtures/dev_sample/` and QA harness.
- **M1** Headless OrbStack+NodeODM pipeline. Lifecycle, EXIF/overlap preflight, `gltf:true`, both presets, Y-up centered `.glb`. Validator runs the real 20-photo fixture.
- **M2** Electron shell and job bridge. Auto OrbStack/NodeODM, native picker, preflight + 2D GPS plot, preset, IPC progress, cancel/errors. Validator E2E: happy path, missing GPS, bad folder, mid-job cancel, stopped-container recovery.
- **M3** Three.js viewer. GLTFLoader, OrbitControls, auto-fit, lighting, elevation exaggeration, wireframe, point-to-point 3D distance/elevation, `.glb`/orthomosaic export. Pipeline-Eng fixes axis/scale/texture. Validator visual QA to `logs/qa/`.
- **M4** Scale hardening for 100+ photos in 64 GB, job history in `runtime/`, Electron Builder to `builds/`. Validator scale + regression + containment + visual sign-off. Coordinator delivers v1 brief.

## 8. Decision log

| Date (ET) | Decision |
|---|---|
| 2026-11-29 19:15 | Workspace name locked: `DroneTerrainApp`. GitHub repo created private as `zbmartin3/DroneTerrainApp`. |
| 2026-11-29 19:19 | Installed OrbStack 2.2.5 from official arm64 dmg (SHA-256 matched Homebrew cask). Do not purchase OrbStack Pro (E3). Personal/dev use only. |
| 2026-11-29 19:20 | Cursor My Machines worker started as `Zachs MacBook Pro`, `--idle-release-timeout 0`, worker-dir `repo/` then project root. |
| 2026-11-29 19:21 | OrbStack `memory_mib=40960` applied (docker Total Memory ~39.2 GiB). |
| 2026-11-29 19:21 | `orthomosaic_path` is `null` when no orthomosaic is produced. |
| 2026-11-29 19:20 | Fixture `dev_sample/`: 20 DJI JPEGs, 20/20 EXIF GPS. Two roughly parallel E–W lines. M4 100+ flight still expected in `fixtures/scale_flight/`. |

## Decision log

Recorded 2026-11-30 for M1. The section above is unchanged.

(a) Fixture geometry: thin 2-line strip, south line 14 photos / north line 6, cross-track 25.2 m, DJI_0035 to DJI_0041 unpaired. Accepted for M1. M4 needs a 100+ photo grid.

(b) `bounds_meters` is `{min_xyz, max_xyz}` in centered meters. No CONTRACT change.

(c) Repo origin is a repo-only SSH deploy key via the host alias `github.com-droneterrain`. No PAT, no pool or minted tokens.

(d) PR #1 rebase-merge rewrote the SHA, so PR #2/#3 were restacked as PR #4/#5 with identical trees. The merge-commit method is used thereafter, and PR #2/#3 are superseded.

(e) Zero-copy NodeODM ingestion: `POST /task/new/init` (multipart fields only, no file parts), then symlinks in the upload directory, then `POST /task/new/commit`. The container entrypoint points `/var/www/tmp` at `/var/www/data/upload-tmp` so commit's `fs.rename` stays on one filesystem and does not copy symlink targets. Each symlink targets the absolute `source_dir` path, which is a per-job read-only bind at that same path. The static compose file keeps only the two runtime binds. The container is recreated for a new source bind only when no task is queued or running.
