import type { DesignKind, DesignObject } from "./design-overlay.ts";

export function designKindLabel(kind: DesignKind): string {
  if (kind === "firepit") return "Firepit";
  if (kind === "plant") return "Plant";
  return "Roof";
}

/**
 * Overlay status line. A refused save stays visible even while an object is
 * selected, so the object does not look successfully saved.
 */
export function designReadout(
  placeKind: DesignKind | null,
  selected: DesignObject | null,
  status: string | null,
): string {
  if (status !== null && /could not be saved/i.test(status)) return status;
  if (placeKind !== null) return `Click the terrain to place a ${designKindLabel(placeKind).toLowerCase()}.`;
  if (selected !== null) {
    return `${designKindLabel(selected.kind)} selected. Drag to move it on the ground. Inspect for a close view, or use Site view to return.`;
  }
  if (status !== null && /could not/i.test(status)) return status;
  return status ?? "Add a firepit, plant, or roof. The measured model stays unchanged.";
}
