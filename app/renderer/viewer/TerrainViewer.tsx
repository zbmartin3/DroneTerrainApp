import { useEffect, useRef, useState } from "react";

import {
  DESIGN_OVERLAY_VERSION,
  type DesignKind,
  type DesignObject,
  type DesignOverlay,
} from "../../shared/design-overlay.ts";
import { exportStatusTone } from "../../shared/export-status.ts";
import { terrainModelUrl } from "../../shared/job-id.ts";
import type { Measurement } from "../../shared/measure.ts";
import type { ViewerJob } from "../../shared/types.ts";
import { designKindLabel } from "./design-layer.ts";
import { TerrainSession, type DesignUpdate, type MeasureUpdate } from "./mount.ts";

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
  const [designObjects, setDesignObjects] = useState<readonly DesignObject[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [placeKind, setPlaceKind] = useState<DesignKind | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [designStatus, setDesignStatus] = useState<string | null>(null);
  const sessionRef = useRef<TerrainSession | null>(null);
  const saveTimer = useRef<number | null>(null);
  const overlayReady = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    overlayReady.current = false;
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
        void window.droneTerrain.loadDesignOverlay(job.job_id).then((result) => {
          if (sessionRef.current !== session) return;
          if (!result.ok) {
            setDesignStatus(result.message);
            overlayReady.current = true;
            return;
          }
          session.setDesignOverlay(result.overlay.objects);
          overlayReady.current = true;
          setDesignStatus(result.warning);
        });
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
      onDesign: (update: DesignUpdate) => {
        setDesignObjects(update.objects);
        setSelectedId(update.selectedId);
        setPlaceKind(update.placeKind);
        setInspecting(update.inspecting);
        if (!overlayReady.current) return;
        if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          const overlay: DesignOverlay = {
            version: DESIGN_OVERLAY_VERSION,
            job_id: job.job_id,
            objects: update.objects,
          };
          void window.droneTerrain.saveDesignOverlay(job.job_id, overlay).then((saved) => {
            if (!saved.ok) setDesignStatus(saved.message);
            else setDesignStatus(`${update.objects.length} design object${update.objects.length === 1 ? "" : "s"} saved.`);
          });
        }, 180);
      },
    });
    sessionRef.current = session;
    session.setExaggeration(exaggeration);
    session.setWireframe(wireframe);
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      if (overlayReady.current) {
        const overlay: DesignOverlay = {
          version: DESIGN_OVERLAY_VERSION,
          job_id: job.job_id,
          objects: session.designObjects(),
        };
        void window.droneTerrain.saveDesignOverlay(job.job_id, overlay).catch(() => undefined);
      }
      overlayReady.current = false;
      session.dispose();
      sessionRef.current = null;
    };
    // The slider state is applied through the handlers below. Reloading on
    // those changes would parse the model again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  const selected = designObjects.find((item) => item.id === selectedId) ?? null;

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
      data-design-count={designObjects.length}
      data-design-selected={selectedId ?? ""}
      data-place-kind={placeKind ?? ""}
      data-inspecting={inspecting ? "on" : "off"}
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
            if (next) sessionRef.current?.setPlaceKind(null);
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
        <button
          type="button"
          className="secondary"
          data-testid="add-firepit"
          aria-pressed={placeKind === "firepit"}
          disabled={status !== "ready" || measuring}
          onClick={() => sessionRef.current?.setPlaceKind(placeKind === "firepit" ? null : "firepit")}
        >
          Firepit
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="add-plant"
          aria-pressed={placeKind === "plant"}
          disabled={status !== "ready" || measuring}
          onClick={() => sessionRef.current?.setPlaceKind(placeKind === "plant" ? null : "plant")}
        >
          Plant
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="add-roof"
          aria-pressed={placeKind === "roof"}
          disabled={status !== "ready" || measuring}
          onClick={() => sessionRef.current?.setPlaceKind(placeKind === "roof" ? null : "roof")}
        >
          Roof
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="rotate-design"
          disabled={selected === null}
          onClick={() => sessionRef.current?.rotateSelected(Math.PI / 12)}
        >
          Rotate
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="scale-design-down"
          disabled={selected === null}
          onClick={() => sessionRef.current?.scaleSelected(0.85)}
        >
          Smaller
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="scale-design-up"
          disabled={selected === null}
          onClick={() => sessionRef.current?.scaleSelected(1.18)}
        >
          Larger
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="remove-design"
          disabled={selected === null}
          onClick={() => sessionRef.current?.removeSelected()}
        >
          Remove
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="inspect-design"
          disabled={selected === null}
          onClick={() => sessionRef.current?.inspectSelected()}
        >
          Inspect
        </button>
        <button
          type="button"
          className="secondary"
          data-testid="site-view"
          disabled={!inspecting}
          onClick={() => sessionRef.current?.restoreSiteView()}
        >
          Site view
        </button>
        <p className="viewer-readout" data-testid="measure-readout">
          {readout(measuring, measureCount, reading, elevationA)}
        </p>
        <p className="viewer-readout" data-testid="design-readout">
          {designReadout(placeKind, selected, designStatus)}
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

function designReadout(placeKind: DesignKind | null, selected: DesignObject | null, status: string | null): string {
  if (placeKind !== null) return `Click the terrain to place a ${designKindLabel(placeKind).toLowerCase()}.`;
  if (selected !== null) {
    return `${designKindLabel(selected.kind)} selected. Drag to move it on the ground. Inspect for a close view, or use Site view to return.`;
  }
  return status ?? "Add a firepit, plant, or roof. The measured model stays unchanged.";
}
