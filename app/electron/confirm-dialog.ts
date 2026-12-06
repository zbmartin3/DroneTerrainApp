/** A confirm dialog is a sheet on the window when one exists. */
export function confirmTarget<T>(parent: T | null): { kind: "window"; parent: T } | { kind: "app" } {
  if (parent !== null) return { kind: "window", parent };
  return { kind: "app" };
}
