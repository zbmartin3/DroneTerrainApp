import { useEffect, useRef, useState } from "react";

import { terrainModelUrl } from "../../shared/job-id.ts";
import type { ViewerJob } from "../../shared/types.ts";
import { TerrainSession } from "./mount.ts";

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const session = new TerrainSession({
      canvas,
      url: terrainModelUrl(job.job_id),
      bounds: job.bounds_meters,
      onProgress: (next) => setLabel(next),
      onReady: (info) => {
        setStatus("ready");
        setLoadMs(info.loadMs);
        setStallMs(info.maxStallMs);
        setLabel("Model ready");
      },
      onError: (message) => {
        setStatus("error");
        setError(message);
        setLabel("The model did not open");
      },
      onStall: (ms) => setStallMs(ms),
    });
    return () => session.dispose();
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
    >
      <div className="viewer-bar">
        <button type="button" data-testid="close-viewer" onClick={onClose}>
          Close
        </button>
        <p data-testid="viewer-progress">{label}</p>
        <p className="north-note" data-testid="north-note">
          The gold marker points north. Up is up.
        </p>
      </div>
      <canvas ref={canvasRef} data-testid="terrain-canvas" />
      {status === "error" ? (
        <p className="viewer-error" data-testid="viewer-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
