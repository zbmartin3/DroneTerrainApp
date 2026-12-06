export type ExportTone = "neutral" | "ok" | "error";

/** "Export canceled." stays neutral. Copy success is quiet. Other lines are errors. */
export function exportStatusTone(message: string): ExportTone {
  if (message === "Export canceled.") return "neutral";
  if (message.startsWith("Copied")) return "ok";
  return "error";
}
