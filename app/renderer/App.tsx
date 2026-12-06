import { useEffect, useState } from "react";

import { estimateLabel } from "../shared/estimate.ts";
import type { AppSnapshot, BoundsMeters, JobPreset, ViewerJob } from "../shared/types.ts";
import { SavedModels } from "./SavedModels";
import { TerrainViewer } from "./viewer/TerrainViewer";
import { FootprintPlot } from "./plot";

function formatBounds(bounds: BoundsMeters): string {
  const axes = ["X", "Y", "Z"] as const;
  return axes
    .map((axis, index) => `${axis} ${bounds.min_xyz[index].toFixed(1)} m to ${bounds.max_xyz[index].toFixed(1)} m`)
    .join(", ");
}

function EnvironmentScreen({ snapshot }: { snapshot: AppSnapshot }) {
  return (
    <section className="panel">
      <h1>{snapshot.statusLine}</h1>
      <p className="lede">The app checks OrbStack, starts it when it is stopped, and connects to the local terrain engine.</p>
    </section>
  );
}

function MissingOrbStack() {
  return (
    <section className="panel">
      <h1>OrbStack is not installed</h1>
      <p className="lede">
        This app builds the terrain model on your Mac with OrbStack. OrbStack is not installed, so there is nothing to start.
        Install OrbStack, open it once so it can finish setting up, then press Retry.
      </p>
      <div className="actions">
        <button type="button" data-testid="retry" onClick={() => void window.droneTerrain.retry()}>
          Retry
        </button>
      </div>
    </section>
  );
}

function PresetControl({ snapshot }: { snapshot: AppSnapshot }) {
  const count = snapshot.preflight?.image_count ?? null;
  const choose = (preset: JobPreset): void => {
    void window.droneTerrain.setPreset(preset);
  };
  return (
    <div className="presets">
        <label>
          <input
            type="radio"
            name="preset"
            value="fast_preview"
            data-testid="preset-fast_preview"
            checked={snapshot.preset === "fast_preview"}
            disabled={!snapshot.presetEnabled}
            onClick={() => choose("fast_preview")}
            onChange={() => choose("fast_preview")}
          />
          Fast preview
        </label>
        <label>
          <input
            type="radio"
            name="preset"
            value="high_detail"
            data-testid="preset-high_detail"
            checked={snapshot.preset === "high_detail"}
            disabled={!snapshot.presetEnabled}
            onClick={() => choose("high_detail")}
            onChange={() => choose("high_detail")}
          />
          High detail
        </label>
      <p className="estimate" data-testid="time-estimate">
        {estimateLabel(snapshot.preset, count)}
      </p>
    </div>
  );
}

function FolderActions({ snapshot }: { snapshot: AppSnapshot }) {
  return (
    <div className="actions">
      <button type="button" data-testid="pick-folder" disabled={!snapshot.pickerEnabled} onClick={() => void window.droneTerrain.pickFolder()}>
        Choose photo folder
      </button>
      <button type="button" data-testid="start-job" disabled={!snapshot.startEnabled} onClick={() => void window.droneTerrain.startJob()}>
        Start
      </button>
      {snapshot.retryEnabled ? (
        <button type="button" className="secondary" data-testid="retry" onClick={() => void window.droneTerrain.retry()}>
          Retry
        </button>
      ) : null}
    </div>
  );
}

function PreflightCard({ snapshot, onOpenViewer }: { snapshot: AppSnapshot; onOpenViewer: (jobId: string) => void }) {
  const report = snapshot.preflight;
  return (
    <section className="card">
      <h2>Photos</h2>
      <p className="path">{snapshot.sourceDir ?? "No folder chosen yet."}</p>
      <PresetControl snapshot={snapshot} />
      {snapshot.phase === "failed" && snapshot.error ? (
        <>
          <h2>{snapshot.error.title}</h2>
          <p className="lede" data-testid="error-detail">{snapshot.error.detail}</p>
        </>
      ) : null}
      <FolderActions snapshot={snapshot} />
      {report ? (
        <>
          <div className="stats">
            <div className="stat">
              <span>Photos</span>
              <strong data-testid="image-count">{report.image_count}</strong>
            </div>
            <div className="stat">
              <span>With GPS</span>
              <strong data-testid="valid-gps-count">{report.valid_gps_count}</strong>
            </div>
            <div className="stat">
              <span>Estimated overlap</span>
              <strong data-testid="overlap">{report.estimated_overlap_pct}%</strong>
            </div>
            <div className="stat">
              <span>Preflight</span>
              <strong data-testid="pass-flag">{report.pass ? "Pass" : "Blocked"}</strong>
            </div>
          </div>
          {snapshot.blockReason ? (
            <p className="reason" data-testid="block-reason">
              {snapshot.blockReason}
            </p>
          ) : null}
          <ul className="warnings" data-testid="warnings">
            {report.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="lede">Choose the folder of drone photos. The files stay where they are.</p>
      )}
      {snapshot.phase === "ready" ? <SavedModels onOpen={onOpenViewer} /> : null}
    </section>
  );
}

function WorkScreen({ snapshot, onOpenViewer }: { snapshot: AppSnapshot; onOpenViewer: (jobId: string) => void }) {
  if (snapshot.phase === "failed" && snapshot.error) {
    return (
      <section className="panel">
        <h1>{snapshot.error.title}</h1>
        <p className="lede" data-testid="error-detail">{snapshot.error.detail}</p>
        <FolderActions snapshot={snapshot} />
        <SavedModels onOpen={onOpenViewer} />
      </section>
    );
  }
  if (snapshot.phase === "canceled") {
    return (
      <section className="panel">
        <h1>Terrain job canceled</h1>
        <p className="lede" data-testid="canceled-detail">The terrain job was canceled. The photo folder can be used again.</p>
        <FolderActions snapshot={snapshot} />
        <SavedModels onOpen={onOpenViewer} />
      </section>
    );
  }
  if (snapshot.phase === "complete" && snapshot.summary) {
    const summary = snapshot.summary;
    return (
      <section className="panel">
        <h1>Terrain model is ready</h1>
        <dl className="summary">
          <div>
            <dt>Model</dt>
            <dd data-testid="summary-model-path">{summary.model_path}</dd>
          </div>
          <div>
            <dt>Bounds</dt>
            <dd data-testid="summary-bounds">{formatBounds(summary.bounds_meters)}</dd>
          </div>
          <div>
            <dt>Ground sample distance</dt>
            <dd data-testid="summary-gsd">{summary.gsd_cm.toFixed(2)} cm</dd>
          </div>
          <div>
            <dt>Processing time</dt>
            <dd data-testid="summary-seconds">{summary.processing_seconds.toFixed(1)} s</dd>
          </div>
        </dl>
        <div className="viewer">
          <h2>3D viewer</h2>
          <p className="lede">Look at the textured model. The gold marker points north.</p>
          <button type="button" data-testid="open-viewer" onClick={() => onOpenViewer(summary.job_id)}>
            Open in viewer
          </button>
          <SavedModels onOpen={onOpenViewer} />
        </div>
        <PresetControl snapshot={snapshot} />
        <FolderActions snapshot={snapshot} />
      </section>
    );
  }
  const percent = snapshot.progress?.percent ?? 0;
  return (
    <section className="panel">
      <h1 data-testid="progress-stage">{snapshot.progress?.stage ?? snapshot.statusLine}</h1>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} data-testid="progress-percent">
        <span data-bucket={String(Math.max(0, Math.min(100, Math.round(percent / 5) * 5)))} />
      </div>
      <p className="lede">{percent}% · {snapshot.statusLine}</p>
      <div className="actions">
        <button type="button" className="danger" data-testid="cancel-job" disabled={!snapshot.cancelEnabled} onClick={() => void window.droneTerrain.cancelJob()}>
          Cancel
        </button>
      </div>
    </section>
  );
}

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [viewerJob, setViewerJob] = useState<ViewerJob | null>(null);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);

  useEffect(() => {
    const api = window.droneTerrain;
    if (!api) return undefined;
    let active = true;
    void api.getState().then((next) => {
      if (active) setSnapshot(next);
    });
    const stop = api.onState((next) => {
      if (active) setSnapshot(next);
    });
    return () => {
      active = false;
      stop();
    };
  }, []);

  useEffect(() => {
    if (snapshot?.phase === "running" || snapshot?.phase === "canceling") setViewerJob(null);
  }, [snapshot?.phase]);

  useEffect(() => {
    const phaseNow = snapshot?.phase;
    if (phaseNow !== "ready" && phaseNow !== "failed" && phaseNow !== "complete" && phaseNow !== "canceled") return undefined;
    let active = true;
    const tick = (): void => {
      void window.droneTerrain.engineStatus().then((result) => {
        if (active && result.ok) setEngineLabel(result.label);
      });
    };
    tick();
    const timer = window.setInterval(tick, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [snapshot?.phase]);

  async function openViewer(jobId: string): Promise<void> {
    setViewerError(null);
    const result = await window.droneTerrain.readJob(jobId);
    if (!result.ok) {
      setViewerError(result.message);
      return;
    }
    setViewerJob(result.job);
  }

  const phase = snapshot?.phase ?? "checking_orbstack";
  const environment = phase === "checking_orbstack" || phase === "starting_orbstack" || phase === "starting_container";
  const showPlot =
    snapshot?.preflight &&
    snapshot.preflight.footprint_points.length > 0 &&
    (phase === "ready" || phase === "canceled" || phase === "failed");
  const failedWithPlot = phase === "failed" && snapshot?.preflight;

  return (
    <main className="app" data-screen={phase} data-testid="screen">
      <header className="top">
        <div>
          <p className="eyebrow">Drone terrain</p>
          <h1>Local photos to a terrain model</h1>
        </div>
        <p className="lede" data-testid="status-line">{snapshot?.statusLine ?? "Checking OrbStack…"}</p>
      </header>
      {engineLabel ? (
        <p className="lede" data-testid="engine-status">{engineLabel}</p>
      ) : null}
      {viewerError ? (
        <p className="reason" data-testid="viewer-open-error">
          {viewerError}
        </p>
      ) : null}
      {snapshot === null || environment ? (
        <div className="screen-center">
          <EnvironmentScreen snapshot={snapshot ?? fallbackChecking()} />
        </div>
      ) : null}
      {snapshot && phase === "orbstack_missing" ? (
        <div className="screen-center">
          <MissingOrbStack />
        </div>
      ) : null}
      {snapshot && (phase === "ready" || (phase === "failed" && snapshot.preflight)) ? (
        <div className="layout">
          <PreflightCard snapshot={snapshot} onOpenViewer={(jobId) => void openViewer(jobId)} />
          <section className="stage">
            {showPlot && snapshot.preflight ? (
              <FootprintPlot points={snapshot.preflight.footprint_points} box={snapshot.preflight.bounding_box_wgs84} />
            ) : (
              <p className="lede">The GPS footprint appears here after a folder is checked.</p>
            )}
          </section>
        </div>
      ) : null}
      {snapshot && phase !== "ready" && phase !== "orbstack_missing" && !environment && !failedWithPlot ? (
        <div className="screen-center">
          <WorkScreen snapshot={snapshot} onOpenViewer={(jobId) => void openViewer(jobId)} />
        </div>
      ) : null}
      {viewerJob ? <TerrainViewer job={viewerJob} onClose={() => setViewerJob(null)} /> : null}
    </main>
  );
}

function fallbackChecking(): AppSnapshot {
  return {
    phase: "checking_orbstack",
    sourceDir: null,
    preset: "fast_preview",
    preflight: null,
    blockReason: null,
    progress: null,
    jobId: null,
    error: null,
    summary: null,
    statusLine: "Checking OrbStack…",
    pickerEnabled: false,
    presetEnabled: false,
    startEnabled: false,
    cancelEnabled: false,
    retryEnabled: false,
  };
}
