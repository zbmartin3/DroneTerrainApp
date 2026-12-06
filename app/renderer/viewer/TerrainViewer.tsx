import { useEffect, useRef, useState } from "react";

import { exportStatusTone } from "../../shared/export-status.ts";
import { terrainModelUrl } from "../../shared/job-id.ts";
import type { Measurement } from "../../shared/measure.ts";
import type { ViewerJob } from "../../shared/types.ts";
import { TerrainSession, type MeasureUpdate } from "./mount.ts";

interface TerrainViewerProps {
  job: ViewerJob;
  onClose: () => void;
}

export function TerrainViewer({ job, onClose }: TerrainViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [label, setLabel] = useState("Loading the model…");
  const [error, setError] = useState<string | null>(null);
  const [stallMs, setStallMs] = useState(0);
  const [loadMs, setLoadMs] = useState(0);
  const [exaggeration, setExaggeration] = useState(1);
  const [wireframe, setWireframe] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [measureCount, setMeasureCount] = useState(0);
  const [reading, setReading] = useState<Measurement | null>(null);
  const [elevationA, setElevationA] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const sessionRef = useRef<TerrainSession | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const session = new TerrainSession({
      canvas,
      url: terrainModelUrl(job.job_id),
      bounds: job.bounds_meters,
      origin: job.origin_offset_xyz,
      onProgress: (next) => setLabel(next),
      onReady: (info) => {
        setStatus("ready");
        setLoadMs(info.loadMs);
        setStallMs(info.maxStallMs);
        setLabel("Model ready");
        void window.droneTerrain.logViewerMemory(job.preset).catch(() => undefined);
      },
      onError: (message) => {
        setStatus("error");
        setError(message);
        setLabel("The model did not open");
      },
      onStall: (ms) => setStallMs(ms),
      onMeasurement: (update: MeasureUpdate) => {
        setMeasureCount(update.count);
        setReading(update.reading);
        setElevationA(update.elevationA);
      },
    });
    sessionRef.current = session;
    session.setExaggeration(exaggeration);
    session.setWireframe(wireframe);
    return () => {
      session.dispose();
      sessionRef.current = null;
    };
    // The slider state is applied through the handlers below. Reloading on
    // those changes would parse the model again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  return (
    <section
      className="viewer-screen"
      data-testid="terrain-viewer"
      data-viewer-status={status}
      data-preset={job.preset}
      data-job-id={job.job_id}
      data-load-ms={Math.round(loadMs)}
      data-max-stall-ms={Math.round(stallMs)}
      data-exaggeration={exaggeration.toFixed(1)}
      data-wireframe={wireframe ? "on" : "off"}
    >
      <div className="viewer-bar">
        <button type="button" data-testid="close-viewer" onClick={onClose}>
          Close
        </button>
        <p data-testid="viewer-progress">{label}</p>
        <p className="north-note" data-testid="north-note">
          The gold arrow points north. Up is up.
        </p>
      </div>
      <div className="viewer-tools">
        <label className="exaggeration">
          Exaggeration
          <input
            type="range"
            min={1}
            max={4}
            step={0.1}
            value={exaggeration}
            data-testid="exaggeration"
            onChange={(event) => {
              const next = Number(event.target.value);
              setExaggeration(next);
              sessionRef.current?.setExaggeration(next);
            }}
          />
          <span data-testid="exaggeration-value">{exaggeration.toFixed(1)}×</span>
        </label>
        <button
          type="button"
          className="secondary"
          data-testid="wireframe-toggle"
          aria-pressed={wireframe}
          onClick={() => {
            const next = !wireframe;
            setWireframe(next);
            sessionRef.current?.setWireframe(next);
          }}
        >
          {wireframe ? "Hide wireframe" : "Wireframe"}
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="measure-toggle"
          aria-pressed={measuring}
          onClick={() => {
            const next = !measuring;
            setMeasuring(next);
            sessionRef.current?.setPicking(next);
            if (!next) {
              setMeasureCount(0);
              setReading(null);
              setElevationA(null);
            }
          }}
        >
          {measuring ? "Stop measuring" : "Measure"}
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="export-model"
          onClick={() => {
            setExportStatus(null);
            void window.droneTerrain.exportJob(job.job_id).then((result) => {
              setExportStatus(result.message);
            });
          }}
        >
          Export
        </button>
        <p className="viewer-readout" data-testid="measure-readout">
          {readout(measuring, measureCount, reading, elevationA)}
        </p>
        <p className={`viewer-readout ${exportClass(exportStatus)}`} data-testid="export-status" data-tone={exportStatus ? exportStatusTone(exportStatus) : "neutral"}>
          {exportStatus ?? "\u00a0"}
        </p>
      </div>
      <div className="viewer-stage">
        <canvas ref={canvasRef} data-testid="terrain-canvas" />
      </div>
      {status === "error" ? (
        <p className="viewer-error" data-testid="viewer-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function exportClass(message: string | null): string {
  if (message === null) return "note";
  const tone = exportStatusTone(message);
  if (tone === "error") return "reason";
  if (tone === "neutral") return "note";
  return "";
}

function meters(value: number): string {
  return `${value.toFixed(2)} m`;
}

function readout(measuring: boolean, count: number, reading: Measurement | null, elevationA: number | null): string {
  if (!measuring) return "Distances stay in true meters.";
  if (count === 0) return "Click two points on the terrain.";
  if (count === 1 || reading === null) {
    return elevationA === null ? "Click the second point." : `Point A ${meters(elevationA)}. Click the second point.`;
  }
  return `3D ${meters(reading.distance3d)} · Horizontal ${meters(reading.horizontal)} · Elevation change ${meters(reading.elevationDelta)} · A ${meters(reading.elevationA)} · B ${meters(reading.elevationB)}`;
}
