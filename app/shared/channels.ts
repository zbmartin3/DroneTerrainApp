export const IPC = {
  getState: "drone:get-state",
  state: "drone:state",
  pickFolder: "drone:pick-folder",
  setPreset: "drone:set-preset",
  startJob: "drone:start-job",
  cancelJob: "drone:cancel-job",
  retry: "drone:retry",
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
