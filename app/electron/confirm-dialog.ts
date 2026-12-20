/** A confirm dialog is a sheet on the window when one exists. */
export function confirmTarget<T>(parent: T | null): { kind: "window"; parent: T } | { kind: "app" } {
  if (parent !== null) return { kind: "window", parent };
  return { kind: "app" };
}

/**
 * One confirm sheet at a time. A second Export or Delete click while a sheet
 * is open returns `ifBusy` and does not open another sheet. Return stays a
 * no-op on the sheet because Cancel is the default and the cancel button.
 */
export function createDialogGate() {
  let open = false;
  return {
    busy(): boolean {
      return open;
    },
    async exclusive<T>(show: () => Promise<T>, ifBusy: T): Promise<T> {
      if (open) return ifBusy;
      open = true;
      try {
        return await show();
      } finally {
        open = false;
      }
    },
  };
}
