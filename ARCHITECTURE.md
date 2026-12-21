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

D1. `centered` in `glb-stats.json` means each component of the axis-aligned bounding-box midpoint is within 0.01 m of 0. The vertex centroid and `centroid_distance_m` are informational and are not part of the pass flag. The previous flag required both the bbox midpoint and the centroid inside 0.05 m, so a canopy-heavy mesh whose box was already on the origin was marked false.

D2. `gsd_cm` is the delivered orthomosaic ground sample distance in centimetres per pixel. It is read from the orthophoto world file (the absolute pixel size in metres, times 100), with the ODM log `GSD:` line as a fallback. The preset `orthophoto-resolution` is a ceiling and cannot be finer than the capture GSD of about 1.45 cm. On this fixture the delivered values match the requests: about 5.00 cm for fast_preview and 2.00 cm for high_detail.

D3. A running job cannot switch `source_dir`. The per-job read-only bind is applied by recreating the container, and that recreate is refused while a task is queued or running. That is an M2 constraint: one source bind for the life of the running container.

D4. high_detail at about 190 MB is accepted for M1. The glb is unindexed geometry plus three 8192 textures. A texture-size cap and indexed geometry for that preset are owed by M3/M4. fast_preview does cap the embedded texture's long side at 3072 so its own glb stays under 30 MB. The cap resamples texels only and is not applied to high_detail.

D5. fast_preview no longer uses `fast-orthophoto: true` with `feature-quality: low`. That path reconstructed 14 of 20 images. OpenSfM never added DJI_0035 through DJI_0040, so the mesh was about 65 by 111 m instead of the full about 114 by 114 m. The sparse cloud also bowed on some runs, which is why reported Y relief ran from about 25 m (the bowl, with roughly 18 percent of vertices more than 10 m from the local median) up to high_detail's about 47 m (real canopy on the east over the open field on the west, plus a low edge skirt). The preview is now `fast-orthophoto: false`, `feature-quality: high`, `min-num-features: 12000`, `sfm-algorithm: triangulation` (one 20-image model; incremental SfM left a separate 5-image component), `gps-accuracy: 1` (the default of 3 m let that low skirt move the Y extent between about 41 m and 47 m), `pc-quality: low`, `mesh-size: 100000`, `mesh-octree-depth: 8`, `skip-3dmodel: true`, `orthophoto-resolution: 5`, `matcher-type: flann`, `matcher-neighbors: 0`. The glb writer caps the embedded texture's long side at 3072 because ODM's packed atlas is already about 29 MB before the mesh and there is no ODM texture-size option. Three runs: 20/20 images in one model, 49.5 to 52.5 s, 23.6 to 24.3 MB, Y extent 40.57 to 41.67 m (2.7 percent spread), under 1.7 percent of vertices more than 10 m from the local median. high_detail options were not changed.

D6. Corrects D5. `gps-accuracy: 1` did not hold raw bbox Y at 40.6 to 41.7 m. The Validator's fresh runs in `logs/qa/m1-fix/validator-20261201T163046/` measured raw bbox Y of 46.70, 45.62, and 41.28 m on the three required runs (12.2% spread) and 41.38, 49.38, and 42.51 m on three more, so 41.28 to 49.38 m across six runs (VERDICT-DRAFT.md, per-run-table.txt). The interior is stable: the p1 to p99 Y span was 38.8 to 40.4 m (4.1% spread) on the three required runs and 38.7 to 41.8 m (7.7%) on all six. The fast_preview stability gate is that p1-p99 Y span across 3 runs stays within 10%, outliers stay under 2%, and 20/20 images are placed. Raw bbox Y is informational. The same outlier metric on high_detail `fcca8bc4` is 2.5% (Y 46.68 m, 189.7 MB; VERDICT-DRAFT.md). Wall-clock time for the preset is about 58 to 61 s: the Validator measured CLI wall 58.5 to 61.3 s, with the cold-container run at 61.3 s, while `processing_seconds` was 51.1 to 53.9 s. The time gate is `processing_seconds` under 60. No further timing change.

D7. M2 bundles the React renderer with Vite. `app/renderer/index.html` is the entry and contains `#root`. Electron starts at `app/electron/bootstrap.cjs`, which registers tsx and loads `app/electron/main.ts`, so the pipeline stays an in-process TypeScript import and `pipeline/src/paths.ts` still resolves `compose.yaml` from its own file URL. The preload script is a separate CommonJS bundle and exposes a typed `contextBridge` API. `contextIsolation` stays true, `nodeIntegration` stays false, and `sandbox` stays true. App code does not set NodeODM options. The app workspace root is `DRONE_TERRAIN_WORKSPACE_ROOT` when that variable is set, otherwise the pipeline `WORKSPACE_ROOT` constant. Automated runs set `DRONE_TERRAIN_HEADLESS=1`, which keeps the window hidden and hides the Dock icon. 2026-12-01.

D8. M3 viewer, 2026-12-05. The renderer loads `model.glb` with Three.js `GLTFLoader` (`three@0.187.0`) inside a module worker. The page streams the file from the `terrain://` protocol, which serves only `runtime/jobs/<job_id>/model.glb` and refuses symlink escapes. The worker parses with `GLTFLoader`, copies positions, normals, and UVs, decodes textures to `ImageBitmap`s, and transfers them to the main thread. The main thread adds one geometry chunk per animation frame and keeps the WebGL loop running, so a high_detail model of about 182 MB (D4) is not parsed on the renderer thread. Geometry, textures, materials, and the WebGL context are disposed when the model changes or the viewer closes. The camera frames X and Z from `bounds_meters` when that span is positive, and frames Y from the vertex p1–p99 extent. Raw Y extremes are not used (N1). The glTF frame is the pipeline frame: +X east, +Y up, +Z south. The camera sits south of the model and above it, looking north, with scale `(1, 1, 1)` and no extra axis flip. Lighting is a hemisphere, a low directional sun, and a fill on a double-sided roughness-1 material so the texture still shows relief. A gold marker is placed on the north edge. `DRONE_TERRAIN_VIEWER_ONLY=1` skips the OrbStack boot so a headless viewer check can open an existing job without starting NodeODM. Point-to-point measurement stores each hit in the terrain group's local frame, so the exaggeration slider (`scale.y` only, from 1 to 4) does not change the numbers. 3D distance is the local Euclidean length. Horizontal distance is the XZ length. Elevation delta is local Y. Absolute elevation is `origin_offset_xyz[2] + local Y`, the elevation of the local origin plus the point's height. Wireframe toggles the material flag and does not move vertices. Export uses the native folder dialog and `fs.copyFile` for `model.glb` and, when the job has one, `orthomosaic.tif`. The destination must stay inside the workspace and outside `fixtures/`. A symlink that would land in the photo library is refused. SHA-256 of each copy must match the source; the files are not decoded or rewritten. Every IPC handler checks the sender frame origin and rejects a payload the channel does not define. The app name is DroneTerrainApp and Chromium's userData, session, crash dumps, and logs live in `runtime/app-data`, not in `~/Library`. The ready screen can change preset without choosing the folder again, and the completion screen has the same preset control. The ready, failed, complete, and canceled screens show whether OrbStack and the processing engine are running, without starting them. A failed job that still has a preflight keeps the footprint plot, the error, and Retry in the same view.

D9. M3 fix, 2026-12-05. Export refuses a destination whose realpath is inside `runtime/` (`jobs/`, `app-data/`, or any subfolder) and refuses the source job's own folder, so copying onto another saved job or onto itself is not reported as success. An existing `model.glb` or `orthomosaic.tif` is replaced only after a confirm dialog whose default and cancel button are Cancel. The folder picker stays `showOpenDialog`. `terrain://` realpaths the job folder and `model.glb` and serves the file only when both are inside `realpath(runtime/jobs)`. A renderer file URL is trusted only when it is the exact resolved `index.html`, not a path that merely ends with that suffix.

D10. M4 app hardening, 2026-12-06. Job history lists each real directory under `runtime/jobs` whose `model.glb` realpath stays inside that directory. The row shows status (`job-status.json` when it is one of complete, canceled, failed, or incomplete; otherwise complete), preset, the `metadata.json` modification time, `processing_seconds`, and image count. `image_count` is not a `metadata.json` field and `CONTRACT.json` is unchanged, so it is read from that job's `preflight.json` only when the file realpath stays inside the job directory. Open loads the saved model in the viewer and does not start a job. Delete asks with Cancel as the default and the escape button, and the dialog is a sheet on the main window. Delete refuses a job path whose `lstat` is a symlink or whose realpath is not exactly `<realpath(runtime/jobs)>/<job id>`. Inside the job it unlinks symlinks without following them, and it refuses a file whose `nlink` is not 1, so a source photo is not removed or unlinked. The app workspace root is `DRONE_TERRAIN_WORKSPACE_ROOT` when that variable is non-empty, otherwise `path.join(os.homedir(), "Documents", "DroneTerrainApp")`. App source has no absolute home path. The pipeline `WORKSPACE_ROOT` constant and `compose.yaml` bind sources stay the locked host path; on this Mac that path is the same directory the app derives, and pipeline sources were not edited. Electron Builder writes an unsigned arm64 `.app` and `.dmg` only under the workspace `builds/` directory (`identity` null, notarization off). The package keeps the pipeline sources and `compose.yaml` beside the main process so `tsx` still resolves them, and Chromium `userData` stays under `runtime/app-data`. The page origin is `app://local`, not `file://`. `file://` loads are canceled unless the realpath is inside the built renderer directory. The production CSP is `default-src 'self'` with no `unsafe-eval`, `unsafe-inline`, or `*`. The camera fits the exaggerated ground from above so the footprint fills the view, and the north arrow's tip and tail stay inside the frame. Changing exaggeration scales Y and refits. The viewer toolbar has a fixed height, and the canvas is absolutely positioned in the stage below it, so the measure readout and the export line do not move the canvas. "Export canceled." uses the neutral text color. Export writes a new file in the destination with `O_EXCL`, checks that realpath, then `rename`s it onto the output name so a symlink at that name is replaced instead of followed. Opening a `high_detail` model logs renderer and GPU working sets from `app.getAppMetrics` as `m4-memory`. Residual: unpackaged Electron (unit tests, e2e, and `npm run dev`) still writes `~/Library/Preferences/com.github.Electron.plist`, because that domain is the Electron binary's bundle id and `app.setPath` cannot move it. The packaged app's `CFBundleIdentifier` is `com.droneterrain.desktop`, so its preferences domain is that id. Any further plist written by the packaged run is named in `logs/m4/pkg1`.

D11. M4 pkg1 warnings, 2026-12-06. Delete preflights the whole job tree (nested directories, symlinks, and hard links) and unlinks nothing until that scan passes, so a hard link refuses the delete and leaves the folder intact. Job ids match `[0-9a-f]` without a case-insensitive flag. Open and delete accept an id only when `readdir` of `runtime/jobs` returns that exact name, and containment uses `realpathSync.native`. Confirm sheets keep Cancel as the default and the cancel button, so Return does not confirm. A second Export or Delete click while a sheet is open does not queue another sheet. The packaged app starts at precompiled `app/dist/main.mjs`. That bundle includes the Electron main process and the pipeline modules it imports. `compose.yaml` is copied beside the bundle at build time; `pipeline/src` is not edited and is not shipped for tsx to compile. The package is ad-hoc signed (`identity: "-"`), `default_app.asar` is removed before signing, and `codesign --verify --deep --strict` is the check. The camera fit uses fill 0.84 so the near edge of the mesh stays inside the view. W6 (the pipeline `WORKSPACE_ROOT` constant) stays with Pipeline-Eng.

D12. M4 Pipeline-Eng, 2026-12-20. W6: the pipeline workspace root is `DRONE_TERRAIN_WORKSPACE_ROOT` when that variable is non-empty, otherwise `path.join(os.homedir(), "Documents", "DroneTerrainApp")`, matching `app/electron/workspace.ts`. `pipeline/compose.yaml` interpolates that resolved absolute path for both runtime bind mounts. Lifecycle passes the resolved root into every `docker compose` invocation. The per-job read-only source bind still uses the same absolute `source_dir` as both source and target. Job data stays bind-mount-only; named and anonymous volumes stay forbidden. N2: the M0 harness no longer requires `fixtures/scale_flight/` to be empty. A populated folder, including the current 74-photo flight, does not fail M0. Warning H: high_detail keeps `use-3dmesh: false`. Baseline job `bea5773e-c945-48b2-bed7-3ac20c7088e2` reconstructed 50/74 photos in 521.9 s at 2 cm GSD, about 294 MB, with vertical extent 27.5 m. Viewer shots of that job show canopy as spikes and vertical faces, which is the 2.5D DSM mesh (`odm_25dmesh`) representing one height per XY cell. A full Poisson 3D mesh (`use-3dmesh: true`) is the stage this preset already avoids because it fails or OOMs on a thin strip and on 100-class photo counts inside the 32 GB container / 40960 MiB VM ceiling. Feature-quality ultra (job `6ea7088a`) and matcher-type bruteforce (job `316acd77`) each kept the same 50 photos and did not recover the unmatched edge frames; bruteforce also kept Y extent about 27.5 m. Gimbal pitch was stored by NodeODM; dropped photos had near-zero matches, not an ignored angle. No bounded preset change is evidenced that would turn those tree walls into a true 3D canopy without risking coverage or the memory ceiling. v1 keeps the measured 2.5D terrain mesh. CONTRACT.json is unchanged.

D13. M4 Pipeline-Eng, 2026-12-20. P1: Compose project name is fixed as `droneterrain` in `pipeline/compose.yaml`, and every lifecycle compose call (`ps`, `up`, `stop`, `down`) passes `-p droneterrain`. The packaged app copies that compose file beside the bundled main process, so the CLI and the packaged app manage one NodeODM container instead of `pipeline-nodeodm-1` and `dist-nodeodm-1`. Job data stays bind-mount-only. P2: a non-empty relative `DRONE_TERRAIN_WORKSPACE_ROOT` is rejected in `pipeline/src/paths.ts` and `app/electron/workspace.ts`, because `path.resolve` would otherwise depend on the process working directory. Unset or empty still defaults to `path.join(os.homedir(), "Documents", "DroneTerrainApp")`. An absolute value still works. CONTRACT.json is unchanged.

D14. M4 Lead-Dev polish, 2026-12-20. N1: the camera still ignores isolated Y outliers beyond a gap from the p1–p99 span, and it now extends the vertical frame through a continuous tail so a real canopy spike stays inside the view at 4× exaggeration. The default fit also pulls back when a box corner would land past 0.96 of the canvas. W7’s 1× near-edge margin is unchanged. N3: `tsx` is a devDependency. Scripts still invoke it for dev, test, build, and e2e; the packaged app does not ship or load it. W1: packaged startup is `app/dist/main.mjs`, which resolves the workspace before loading `app-main.mjs`. A non-empty relative `DRONE_TERRAIN_WORKSPACE_ROOT` writes the existing absolute-path error to stderr and exits 1, including under `DRONE_TERRAIN_HEADLESS=1`. Unset, empty, and absolute roots start as before. `pipeline/` was not edited. CONTRACT.json is unchanged.

D15. Post-v1 F2, 2026-12-20. Design objects (firepit, plant, roof) are an overlay in a separate scene group. Positions stay in the unexaggerated local terrain frame. The overlay group uses the same Y-only exaggeration as the terrain so objects remain on the displayed surface. Measurement raycasts and camera framing ignore the overlay. The overlay is stored at `runtime/jobs/<job_id>/design-overlay.json` and does not rewrite `model.glb` or `metadata.json`. CONTRACT.json is unchanged.

D16. Post-v1 design realism, 2026-12-21. Overlay objects keep the PR #17 `design-overlay.json` schema. The firepit is true-scale procedural geometry about 1.36 m across, with individual stones, a fire bowl, logs, ash, a flame, and a point light that lights nearby ground, plus contact shadows. Plant and roof use recognizable form and canvas-generated materials at plausible sizes. Inspect frames the selected object; Site view returns to the fitted terrain camera. A ground ring and pin mark each object on the full-site view. W2 seating samples terrain heights under the footprint, fits a plane, and tilts the object to that local slope so the edges follow the ground; tilt is derived at draw time and is not written to the overlay file. A dangling symlink at `design-overlay.json` is refused on save and left unchanged. An optional Gemini key is read from `GEMINI_API_KEY` when set, otherwise from `runtime/ai-provider.json`, which stays gitignored with `runtime/`. The key is never logged, committed, or displayed; callers may see only whether a key is configured. The later text-to-overlay step will use Gemini when that key is present and will fall back gracefully when it is not. Text-to-overlay is not implemented in this pass. CONTRACT.json is unchanged.

D17. Post-v1 design realism iteration 2, 2026-12-21. The firepit uses rounded fieldstones, bark logs with cut ends and charring, a readable ash-and-ember bowl, and layered translucent flame tongues with the existing flicker and a stronger fire light. The plant canopy is leaf cards on a visible trunk and branches. Inspect sits closer so a true-scale firepit fills a useful part of the frame. Roof posts stretch to the sampled terrain under each foot after the plane seat, and roof seating samples a denser footprint and nearby ground when a mesh hole misses. A refused overlay save keeps the readout `The design overlay could not be saved.` even while an object is selected. Overlay schema, `model.glb`, and `metadata.json` are unchanged. CONTRACT.json is unchanged.

D18. Post-v1 design realism iteration 3, 2026-12-21. Overlay objects keep the PR #17 schema. Surface detail is generated on canvas in the app: translucent flame with a bright core fading to orange and red, bark logs with irregular broken ends and char, rock-textured fieldstones, a weathered metal bowl, and a plant with varied leaf cards and a bark trunk. Roof posts over a mesh hole seat on the nearest valid ground, including after yaw and scale. Overlay schema, `model.glb`, and `metadata.json` are unchanged. CONTRACT.json is unchanged.

D19. Post-v1 design realism iteration 4, 2026-12-21. Overlay objects keep the PR #17 schema. Geometry and volume change in the app: rounded irregular fieldstones, separate flame tongues of different heights with rising embers, logs with varied thickness, slight bends, and char strongest at the burning ends, and plant leaves with thickness and irregular outlines on the bark trunk. Hole-post sampling still returns a direct hit on solid ground, and when the mesh misses it walks back to the closest rim and then checks a small local neighborhood. Overlay schema, `model.glb`, and `metadata.json` are unchanged. CONTRACT.json is unchanged.

D21. Post-v1 design realism iteration 6, 2026-12-21. Overlay objects keep the PR #17 schema. The firepit restores the packed fieldstone ring: stones of varied size touch and stack around the bowl, with irregular rock colour and roughness generated on canvas. Flame tongues stay separate and keep a wood-fire body of orange and red with a yellow core, wider and softer than thin ribbons, with a glow on the logs and bowl. The bowl keeps the weathered interior and readable ash. Logs use irregular bark and char without a regular lattice, and uneven thickness rather than straight even cylinders. Plant leaves have irregular outlines, curl, and thickness, and the canopy stays at least as dense as the previous packed canopy. Hole-post sampling is unchanged from iteration 4. Overlay schema, `model.glb`, and `metadata.json` are unchanged. CONTRACT.json is unchanged.

D22. Post-v1 design realism iteration 7, 2026-12-21. Overlay objects keep the PR #17 schema. The packed two-course fieldstone ring stays: stones still touch and stack, with wider size and shape variation, fracture-cut silhouettes, less repeating canvas rock, and contact shadow in the joints. The bowl is weathered cast iron with soot, an uneven rim, and an ash-and-ember bed that the logs sit in. Logs keep irregular bark ridges and charred broken ends. Flame tongues stay orange and red with a yellow core, and the silhouette is broken into separate turbulent licks with glow on the logs and inner bowl. Plant leaves keep a dense canopy, with irregular outlines, visible veins, and surface mottling. Hole-post sampling is unchanged from iteration 4. Overlay schema, `model.glb`, and `metadata.json` are unchanged. CONTRACT.json is unchanged.
