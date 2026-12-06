import { useState } from "react";

import type { SavedJob } from "../shared/types.ts";

function presetLabel(preset: SavedJob["preset"]): string {
  return preset === "high_detail" ? "High detail" : "Fast preview";
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function SavedModels({ onOpen }: { onOpen: (jobId: string) => void }) {
  const [jobs, setJobs] = useState<SavedJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  async function toggle(): Promise<void> {
    if (open) {
      setOpen(false);
      return;
    }
    const result = await window.droneTerrain.listJobs();
    if (!result.ok) {
      setError(result.message);
      setJobs([]);
      setOpen(true);
      return;
    }
    setError(null);
    setJobs(result.jobs);
    setOpen(true);
  }

  return (
    <div className="saved-models">
      <button type="button" className="secondary" data-testid="open-saved-models" onClick={() => void toggle()}>
        {open ? "Hide saved models" : "Open a saved model"}
      </button>
      {open && error ? <p className="reason">{error}</p> : null}
      {open && jobs && jobs.length === 0 && !error ? <p className="lede">No saved terrain models yet.</p> : null}
      {open && jobs && jobs.length > 0 ? (
        <ul className="saved-list" data-testid="saved-job-list">
          {jobs.map((job) => (
            <li key={job.job_id}>
              <button type="button" data-testid="saved-job" data-job-id={job.job_id} onClick={() => onOpen(job.job_id)}>
                {presetLabel(job.preset)} · {megabytes(job.byte_size)} · {job.gsd_cm.toFixed(2)} cm
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
