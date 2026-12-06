export const IPC = {
  getState: "drone:get-state",
  state: "drone:state",
  pickFolder: "drone:pick-folder",
  setPreset: "drone:set-preset",
  startJob: "drone:start-job",
  cancelJob: "drone:cancel-job",
  retry: "drone:retry",
  listJobs: "drone:list-jobs",
  readJob: "drone:read-job",
  exportJob: "drone:export-job",
  engineStatus: "drone:engine-status",
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
