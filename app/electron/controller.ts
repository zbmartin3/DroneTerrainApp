import fs from "node:fs";
import path from "node:path";

import { cancelJob, ensureNodeOdm, ensureOrbStack, inspectFolder, runJob } from "../../pipeline/src/index.ts";
import type { PreflightReport } from "../../pipeline/src/preflight.ts";
import { IPC } from "../shared/channels.ts";
import type { DesignOverlay } from "../shared/design-overlay.ts";
import type { AppSnapshot, JobSummary, PreflightView, SavedJob, ViewerJob } from "../shared/types.ts";
import { DesignOverlayError, loadDesignOverlay, saveDesignOverlay } from "./design-overlay-io.ts";
import { readEngineStatus } from "./engine-status.ts";
import { ExportConfirmError, ExportError, exportJobFiles } from "./export-job.ts";
import { JobDeleteError, deleteSavedJob, listSavedJobs, readSavedJob } from "./job-library.ts";
import { jobsDir, workspaceRoot } from "./workspace.ts";
import { validateChosenDirectory, validateIpc, type IpcDecision } from "./ipc-validate.ts";
import { initialSnapshot, reduce, type MachineEvent } from "./job-machine.ts";
import { orbStackInstalled, orbStackLooksRunning } from "./orbstack.ts";
import {
  containerRecoveredError,
  folderError,
  isCanceledError,
  isContainerError,
  noJpegError,
  plainError,
} from "./plain-errors.ts";
import { clampPercent, stageForTask } from "./progress.ts";

type CommandResult = { ok: true } | { ok: false; message: string };

function toView(report: PreflightReport): PreflightView {
  return {
    source_dir: report.source_dir,
    image_count: report.image_count,
    valid_gps_count: report.valid_gps_count,
    bounding_box_wgs84: { ...report.bounding_box_wgs84 },
    footprint_points: report.footprint_points.map((point) => ({ ...point })),
    estimated_overlap_pct: report.estimated_overlap_pct,
    warnings: [...report.warnings],
    pass: report.pass,
  };
}

function canceledMarker(jobId: string): boolean {
  const markerPath = path.join(jobsDir(), jobId, "job-status.json");
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(markerPath, "utf8"));
    if (typeof parsed !== "object" || parsed === null || !("status" in parsed)) return false;
    return (parsed as { status: unknown }).status === "canceled";
  } catch {
    return false;
  }
}

export class AppController {
  private snapshot: AppSnapshot = initialSnapshot();
  private jobActive = false;
  private cancelRequested = false;
  private cancelPromise: Promise<void> | null = null;

  constructor(
    private readonly emit: (snapshot: AppSnapshot) => void,
    private readonly pickDirectory: () => Promise<string | null>,
    private readonly pickExportDirectory: () => Promise<string | null> = async () => null,
    private readonly confirmOverwrite: () => Promise<boolean> = async () => false,
    private readonly confirmDelete: () => Promise<boolean> = async () => false,
  ) {}

  getSnapshot(): AppSnapshot {
    return this.snapshot;
  }

  /** True while this process is preparing or submitting its own job. */
  isJobActive(): boolean {
    return this.jobActive;
  }

  private dispatch(event: MachineEvent): void {
    this.snapshot = reduce(this.snapshot, event);
    console.log(`m2-phase ${this.snapshot.phase}`);
    this.emit(this.snapshot);
  }

  private async recover(sourceDir: string | null): Promise<boolean> {
    try {
      await ensureOrbStack();
      await ensureNodeOdm(sourceDir === null ? {} : { sourceDir });
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  async boot(): Promise<void> {
    if (this.jobActive) return;
    if (process.env.DRONE_TERRAIN_VIEWER_ONLY === "1") {
      this.dispatch({ type: "environment_ready" });
      return;
    }
    this.dispatch({ type: "boot" });
    if (!orbStackInstalled()) {
      this.dispatch({ type: "orbstack_missing" });
      return;
    }
    if (!orbStackLooksRunning()) this.dispatch({ type: "orbstack_starting" });
    try {
      await ensureOrbStack();
    } catch (error) {
      console.error(error);
      this.dispatch({ type: "failed", error: plainError(error) });
      return;
    }
    this.dispatch({ type: "container_starting" });
    const sourceDir = this.snapshot.sourceDir;
    try {
      await ensureNodeOdm(sourceDir === null ? {} : { sourceDir });
    } catch (error) {
      console.error(error);
      if (error instanceof Error && /previous workspace folder/.test(error.message)) {
        this.dispatch({ type: "failed", error: plainError(error) });
        return;
      }
      const restarted = await this.recover(sourceDir);
      if (!restarted) {
        this.dispatch({ type: "failed", error: containerRecoveredError(false) });
        return;
      }
    }
    this.dispatch({ type: "environment_ready" });
    if (this.snapshot.sourceDir !== null) await this.inspect(this.snapshot.sourceDir);
  }

  async pickFolder(): Promise<CommandResult> {
    if (this.jobActive) {
      return { ok: false, message: "The photo folder cannot be changed while a job is running." };
    }
    const decision = validateIpc(IPC.pickFolder, undefined, this.snapshot);
    if (!decision.ok) return decision;
    const picked = await this.pickDirectory();
    if (picked === null) return { ok: true };
    if (this.jobActive) {
      return { ok: false, message: "The photo folder cannot be changed while a job is running." };
    }
    const chosen = validateChosenDirectory(picked);
    if (!chosen.ok) {
      this.dispatch({ type: "failed", error: folderError(chosen.message), sourceDir: null });
      return chosen;
    }
    return this.inspect(chosen.path);
  }

  private async inspect(folder: string): Promise<CommandResult> {
    if (this.jobActive) {
      return { ok: false, message: "The photo folder cannot be changed while a job is running." };
    }
    try {
      const report = inspectFolder(folder);
      if (report.image_count === 0) {
        this.dispatch({ type: "failed", error: noJpegError(), sourceDir: report.source_dir });
        return { ok: false, message: noJpegError().detail };
      }
      this.dispatch({ type: "preflight_ready", report: toView(report) });
      return { ok: true };
    } catch (error) {
      console.error(error);
      const plain = plainError(error);
      this.dispatch({ type: "failed", error: plain, sourceDir: folder });
      return { ok: false, message: plain.detail };
    }
  }

  setPreset(payload: unknown): IpcDecision {
    const decision = validateIpc(IPC.setPreset, payload, this.snapshot);
    if (!decision.ok || decision.preset === undefined) return decision;
    this.dispatch({ type: "preset", preset: decision.preset });
    return { ok: true };
  }

  async startJob(): Promise<CommandResult> {
    const decision = validateIpc(IPC.startJob, undefined, this.snapshot);
    if (!decision.ok) return decision;
    if (this.jobActive) return { ok: false, message: "A terrain job is already running." };
    const sourceDir = this.snapshot.sourceDir;
    const preset = this.snapshot.preset;
    if (sourceDir === null) return { ok: false, message: "Choose a folder of drone photos." };
    this.jobActive = true;
    this.cancelRequested = false;
    this.cancelPromise = null;
    this.dispatch({ type: "job_started" });
    let activeJobId: string | null = null;
    try {
      const result = await runJob({
        sourceDir,
        preset,
        pollMs: 2_000,
        onProgress: (info) => {
          activeJobId = info.uuid;
          this.dispatch({
            type: "progress",
            jobId: info.uuid,
            progress: { stage: stageForTask(info.statusCode), percent: clampPercent(info.progress) },
          });
          if (this.cancelRequested && this.cancelPromise === null) {
            this.cancelPromise = cancelJob(info.uuid).then(() => undefined);
          }
        },
      });
      if (this.cancelRequested) {
        await this.finishCancel(activeJobId ?? result.metadata.job_id);
        return { ok: true };
      }
      const metadata = result.metadata;
      const summary: JobSummary = {
        job_id: metadata.job_id,
        model_path: metadata.model_path,
        bounds_meters: {
          min_xyz: [metadata.bounds_meters.min_xyz[0], metadata.bounds_meters.min_xyz[1], metadata.bounds_meters.min_xyz[2]],
          max_xyz: [metadata.bounds_meters.max_xyz[0], metadata.bounds_meters.max_xyz[1], metadata.bounds_meters.max_xyz[2]],
        },
        gsd_cm: metadata.gsd_cm,
        processing_seconds: metadata.processing_seconds,
        preset: metadata.preset,
      };
      this.dispatch({ type: "completed", summary });
      return { ok: true };
    } catch (error) {
      if (this.cancelRequested || isCanceledError(error)) {
        await this.finishCancel(activeJobId);
        return { ok: true };
      }
      console.error(error);
      if (isContainerError(error)) {
        const restarted = await this.recover(sourceDir);
        this.dispatch({ type: "failed", error: containerRecoveredError(restarted) });
        return { ok: false, message: containerRecoveredError(restarted).detail };
      }
      const plain = plainError(error);
      this.dispatch({ type: "failed", error: plain });
      return { ok: false, message: plain.detail };
    } finally {
      this.jobActive = false;
    }
  }

  async cancel(): Promise<CommandResult> {
    const decision = validateIpc(IPC.cancelJob, undefined, this.snapshot);
    if (!decision.ok) return decision;
    this.cancelRequested = true;
    this.dispatch({ type: "cancel_requested" });
    const jobId = this.snapshot.jobId;
    if (jobId !== null && this.cancelPromise === null) {
      this.cancelPromise = cancelJob(jobId).then(() => undefined);
    }
    return { ok: true };
  }

  listJobs(payload: unknown): { ok: true; jobs: SavedJob[] } | { ok: false; message: string } {
    const decision = validateIpc(IPC.listJobs, payload, this.snapshot);
    if (!decision.ok) return decision;
    try {
      return { ok: true, jobs: listSavedJobs(jobsDir()) };
    } catch (error) {
      console.error(error);
      return { ok: false, message: "The saved models could not be read." };
    }
  }

  readJob(payload: unknown): { ok: true; job: ViewerJob } | { ok: false; message: string } {
    const decision = validateIpc(IPC.readJob, payload, this.snapshot);
    if (!decision.ok) return decision;
    if (decision.jobId === undefined) return { ok: false, message: "Choose a saved model." };
    try {
      return { ok: true, job: readSavedJob(jobsDir(), decision.jobId) };
    } catch (error) {
      console.error(error);
      return { ok: false, message: "That saved model could not be opened." };
    }
  }

  loadDesignOverlay(payload: unknown):
    | { ok: true; overlay: DesignOverlay; warning: string | null }
    | { ok: false; message: string } {
    const decision = validateIpc(IPC.loadDesignOverlay, payload, this.snapshot);
    if (!decision.ok) return decision;
    if (decision.jobId === undefined) return { ok: false, message: "Choose a saved model." };
    try {
      readSavedJob(jobsDir(), decision.jobId);
      const loaded = loadDesignOverlay(jobsDir(), decision.jobId);
      return { ok: true, overlay: loaded.overlay, warning: loaded.warning };
    } catch (error) {
      console.error(error);
      if (error instanceof DesignOverlayError) return { ok: false, message: error.message };
      return { ok: false, message: "The design overlay could not be read." };
    }
  }

  saveDesignOverlay(payload: unknown): { ok: true } | { ok: false; message: string } {
    const decision = validateIpc(IPC.saveDesignOverlay, payload, this.snapshot);
    if (!decision.ok) return decision;
    if (decision.jobId === undefined) return { ok: false, message: "Choose a saved model." };
    try {
      readSavedJob(jobsDir(), decision.jobId);
      saveDesignOverlay(jobsDir(), decision.jobId, decision.overlay);
      return { ok: true };
    } catch (error) {
      console.error(error);
      if (error instanceof DesignOverlayError) return { ok: false, message: error.message };
      return { ok: false, message: "The design overlay could not be saved." };
    }
  }

  engineStatus(payload: unknown): { ok: true; label: string } | { ok: false; message: string } {
    const decision = validateIpc(IPC.engineStatus, payload, this.snapshot);
    if (!decision.ok) return decision;
    return { ok: true, label: readEngineStatus().label };
  }

  async exportJob(payload: unknown): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
    const decision = validateIpc(IPC.exportJob, payload, this.snapshot);
    if (!decision.ok) return decision;
    if (decision.jobId === undefined) return { ok: false, message: "Choose a saved model." };
    const destination = await this.pickExportDirectory();
    if (destination === null) return { ok: true, message: "Export canceled." };
    const request = {
      jobsDir: jobsDir(),
      workspaceRoot: workspaceRoot(),
      jobId: decision.jobId,
      destinationDir: destination,
    };
    try {
      readSavedJob(jobsDir(), decision.jobId);
      return await this.copyExport(request, false);
    } catch (error) {
      if (error instanceof ExportConfirmError) {
        const confirmed = await this.confirmOverwrite();
        if (!confirmed) return { ok: true, message: "Export canceled." };
        try {
          return await this.copyExport(request, true);
        } catch (confirmedError) {
          console.error(confirmedError);
          if (confirmedError instanceof ExportError) return { ok: false, message: confirmedError.message };
          return { ok: false, message: "The terrain model could not be exported." };
        }
      }
      console.error(error);
      if (error instanceof ExportError) return { ok: false, message: error.message };
      return { ok: false, message: "The terrain model could not be exported." };
    }
  }

  private async copyExport(
    request: { jobsDir: string; workspaceRoot: string; jobId: string; destinationDir: string },
    overwrite: boolean,
  ): Promise<{ ok: true; message: string }> {
    const exported = await exportJobFiles({ ...request, overwrite });
    const message = exported.orthomosaicPath === null ? "Copied the terrain model." : "Copied the terrain model and the orthomosaic.";
    return { ok: true, message };
  }

  async deleteJob(payload: unknown): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
    const decision = validateIpc(IPC.deleteJob, payload, this.snapshot);
    if (!decision.ok) return decision;
    if (decision.jobId === undefined) return { ok: false, message: "Choose a saved model." };
    const confirmed = await this.confirmDelete();
    if (!confirmed) return { ok: true, message: "Delete canceled." };
    try {
      deleteSavedJob(jobsDir(), decision.jobId);
      return { ok: true, message: "Deleted the saved model." };
    } catch (error) {
      console.error(error);
      if (error instanceof JobDeleteError) return { ok: false, message: error.message };
      return { ok: false, message: "That saved model could not be deleted." };
    }
  }

  async retry(): Promise<CommandResult> {
    const decision = validateIpc(IPC.retry, undefined, this.snapshot);
    if (!decision.ok) return decision;
    this.dispatch({ type: "retry" });
    await this.boot();
    return { ok: true };
  }

  private async finishCancel(jobId: string | null): Promise<void> {
    if (this.cancelPromise) {
      try {
        await this.cancelPromise;
      } catch (error) {
        console.error(error);
      }
    }
    if (jobId !== null && canceledMarker(jobId)) {
      console.log(`m2-canceled-marker ${path.join(jobsDir(), jobId, "job-status.json")}`);
      this.dispatch({ type: "canceled" });
      return;
    }
    this.dispatch({
      type: "failed",
      error: {
        code: "cancel",
        title: "The job did not finish canceling",
        detail: "The terrain job did not record a canceled status. Retry.",
      },
    });
  }
}
