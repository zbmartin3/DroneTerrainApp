import type { AppSnapshot, JobPreset, Phase, PlainError, PreflightView, Progress, JobSummary } from "../shared/types.ts";

export type MachineEvent =
  | { type: "boot" }
  | { type: "orbstack_missing" }
  | { type: "orbstack_starting" }
  | { type: "container_starting" }
  | { type: "environment_ready" }
  | { type: "preflight_ready"; report: PreflightView }
  | { type: "failed"; error: PlainError; sourceDir?: string | null }
  | { type: "preset"; preset: JobPreset }
  | { type: "job_started" }
  | { type: "progress"; jobId: string; progress: Progress }
  | { type: "completed"; summary: JobSummary }
  | { type: "cancel_requested" }
  | { type: "canceled" }
  | { type: "retry" };

type SnapshotCore = Omit<
  AppSnapshot,
  "pickerEnabled" | "presetEnabled" | "startEnabled" | "cancelEnabled" | "retryEnabled"
>;

const BUSY = new Set<Phase>(["running", "canceling"]);
const BOOTING = new Set<Phase>(["checking_orbstack", "starting_orbstack", "starting_container"]);

export function blockReasonFor(report: PreflightView): string | null {
  if (report.pass) return null;
  const errorLine = report.warnings.find((warning) => warning.startsWith("error:"));
  if (report.image_count === 0 || (errorLine?.includes("no .jpg") ?? false) || (errorLine?.includes("no .jpeg") ?? false)) {
    return "This folder has no JPEG photos. Choose a folder of drone pictures.";
  }
  if ((errorLine?.includes("GPS") ?? false) || report.valid_gps_count < report.image_count) {
    return "Some photos are missing GPS locations, so the terrain job cannot start.";
  }
  return "These photos are not ready to process.";
}

function coreOf(state: AppSnapshot): SnapshotCore {
  return {
    phase: state.phase,
    sourceDir: state.sourceDir,
    preset: state.preset,
    preflight: state.preflight,
    blockReason: state.blockReason,
    progress: state.progress,
    jobId: state.jobId,
    error: state.error,
    summary: state.summary,
    statusLine: state.statusLine,
  };
}

function finish(core: SnapshotCore): AppSnapshot {
  const booting = BOOTING.has(core.phase);
  const busy = BUSY.has(core.phase);
  const canEdit = !busy && !booting && core.phase !== "orbstack_missing";
  const canStart = core.phase === "ready" || core.phase === "canceled" || core.phase === "complete";
  return {
    ...core,
    pickerEnabled: canEdit,
    presetEnabled: canEdit,
    startEnabled: canStart && core.preflight?.pass === true && core.sourceDir !== null,
    cancelEnabled: core.phase === "running",
    retryEnabled: core.phase === "failed" || core.phase === "orbstack_missing" || core.phase === "canceled",
  };
}

export function initialSnapshot(): AppSnapshot {
  return finish({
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
  });
}

function readyLine(state: SnapshotCore): string {
  if (state.blockReason) return state.blockReason;
  if (state.preflight?.pass) return "Ready to build terrain.";
  return "Choose a folder of drone photos.";
}

export function reduce(state: AppSnapshot, event: MachineEvent): AppSnapshot {
  const core = coreOf(state);
  switch (event.type) {
    case "boot":
      if (BUSY.has(state.phase)) return state;
      return finish({
        ...core,
        phase: "checking_orbstack",
        error: null,
        progress: null,
        summary: null,
        jobId: null,
        statusLine: "Checking OrbStack…",
      });
    case "orbstack_missing":
      return finish({
        ...core,
        phase: "orbstack_missing",
        error: null,
        progress: null,
        statusLine: "OrbStack is not installed.",
      });
    case "orbstack_starting":
      return finish({
        ...core,
        phase: "starting_orbstack",
        error: null,
        statusLine: "Starting OrbStack…",
      });
    case "container_starting":
      return finish({
        ...core,
        phase: "starting_container",
        error: null,
        statusLine: "Starting the local processing engine…",
      });
    case "environment_ready":
      if (BUSY.has(state.phase)) return state;
      return finish({
        ...core,
        phase: "ready",
        error: null,
        progress: null,
        jobId: null,
        statusLine: readyLine(core),
      });
    case "preflight_ready": {
      if (BUSY.has(state.phase)) return state;
      const blockReason = blockReasonFor(event.report);
      const next: SnapshotCore = {
        ...core,
        phase: "ready",
        sourceDir: event.report.source_dir,
        preflight: event.report,
        blockReason,
        error: null,
        summary: null,
        progress: null,
        jobId: null,
        statusLine: blockReason ?? "Ready to build terrain.",
      };
      return finish(next);
    }
    case "failed":
      return finish({
        ...core,
        phase: "failed",
        sourceDir: event.sourceDir === undefined ? core.sourceDir : event.sourceDir,
        preflight: event.sourceDir === undefined ? core.preflight : null,
        blockReason: event.sourceDir === undefined ? core.blockReason : null,
        error: event.error,
        progress: null,
        summary: null,
        jobId: event.sourceDir === undefined ? core.jobId : null,
        statusLine: event.error.title,
      });
    case "preset":
      if (!state.presetEnabled) return state;
      return finish({ ...core, preset: event.preset });
    case "job_started":
      if (!state.startEnabled || state.sourceDir === null) return state;
      return finish({
        ...core,
        phase: "running",
        error: null,
        summary: null,
        jobId: null,
        progress: { stage: "Submitting photos", percent: 0 },
        statusLine: "Submitting photos",
      });
    case "progress":
      if (state.phase !== "running" && state.phase !== "canceling") return state;
      return finish({
        ...core,
        jobId: event.jobId,
        progress: event.progress,
        statusLine: state.phase === "canceling" ? "Canceling the terrain job…" : event.progress.stage,
      });
    case "completed":
      if (state.phase !== "running") return state;
      return finish({
        ...core,
        phase: "complete",
        summary: event.summary,
        jobId: event.summary.job_id,
        progress: { stage: "Complete", percent: 100 },
        error: null,
        statusLine: "Terrain model is ready.",
      });
    case "cancel_requested":
      if (state.phase !== "running") return state;
      return finish({
        ...core,
        phase: "canceling",
        statusLine: "Canceling the terrain job…",
      });
    case "canceled":
      if (state.phase !== "canceling" && state.phase !== "running") return state;
      return finish({
        ...core,
        phase: "canceled",
        progress: null,
        error: null,
        statusLine: "The terrain job was canceled.",
      });
    case "retry":
      if (!state.retryEnabled) return state;
      return finish({
        ...core,
        phase: "checking_orbstack",
        error: null,
        progress: null,
        summary: null,
        jobId: null,
        statusLine: "Checking OrbStack…",
      });
    default:
      return state;
  }
}
