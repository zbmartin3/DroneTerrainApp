import { useState } from "react";

import type { SavedJob, SavedJobStatus } from "../shared/types.ts";

function presetLabel(preset: SavedJob["preset"]): string {
  return preset === "high_detail" ? "High detail" : "Fast preview";
}

function statusLabel(status: SavedJobStatus): string {
  if (status === "complete") return "Complete";
  if (status === "canceled") return "Canceled";
  if (status === "failed") return "Failed";
  return "Incomplete";
}

function dateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function summary(job: SavedJob): string {
  const photos = job.image_count === null ? "Photo count unavailable" : `${job.image_count} photos`;
  return `${statusLabel(job.status)} · ${presetLabel(job.preset)} · ${dateLabel(job.date)} · ${job.processing_seconds.toFixed(1)} s · ${photos}`;
}

export function SavedModels({ onOpen }: { onOpen: (jobId: string) => void }) {
  const [jobs, setJobs] = useState<SavedJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  async function refresh(): Promise<void> {
    const result = await window.droneTerrain.listJobs();
    if (!result.ok) {
      setError(result.message);
      setJobs([]);
      return;
    }
    setError(null);
    setJobs(result.jobs);
  }

  async function toggle(): Promise<void> {
    if (open) {
      setOpen(false);
      return;
    }
    await refresh();
    setOpen(true);
  }

  async function remove(jobId: string): Promise<void> {
    setNotice(null);
    const result = await window.droneTerrain.deleteJob(jobId);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    setNotice(result.message);
    await refresh();
  }

  return (
    <div className="saved-models">
      <button type="button" className="secondary" data-testid="open-saved-models" onClick={() => void toggle()}>
        {open ? "Hide job history" : "Job history"}
      </button>
      {open && error ? <p className="reason">{error}</p> : null}
      {open && notice ? (
        <p className={notice === "Delete canceled." ? "note" : "lede"} data-testid="delete-notice">
          {notice}
        </p>
      ) : null}
      {open && jobs && jobs.length === 0 && !error ? <p className="lede">No saved terrain models yet.</p> : null}
      {open && jobs && jobs.length > 0 ? (
        <ul className="saved-list" data-testid="saved-job-list">
          {jobs.map((job) => (
            <li key={job.job_id} className="saved-row">
              <p className="saved-summary" data-testid="saved-job-summary">
                {summary(job)}
              </p>
              <button type="button" data-testid="saved-job" data-job-id={job.job_id} onClick={() => onOpen(job.job_id)}>
                Open
              </button>
              <button
                type="button"
                className="secondary"
                data-testid="delete-job"
                data-job-id={job.job_id}
                onClick={() => void remove(job.job_id)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
