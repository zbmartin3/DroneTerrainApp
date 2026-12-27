export interface ContextProbe {
  isContextLost(): boolean;
}

export interface CanvasLike {
  getContext(contextId: "webgl2" | "webgl"): ContextProbe | null;
}

export interface ReplaceableCanvas extends CanvasLike {
  cloneNode(deep?: boolean): unknown;
  replaceWith(node: never): void;
}

/** True when this canvas already owns a WebGL context that has been lost. */
export function canvasContextLost(canvas: CanvasLike): boolean {
  const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  return context !== null && context.isContextLost();
}

/**
 * A canvas whose context was lost cannot host another WebGLRenderer.
 * Callers that keep the same DOM node across dispose/remount must swap in a
 * fresh canvas before constructing the next session.
 */
export function canvasForNewSession<T extends ReplaceableCanvas>(canvas: T): T {
  if (!canvasContextLost(canvas)) return canvas;
  const replacement = canvas.cloneNode(false) as T;
  canvas.replaceWith(replacement as never);
  return replacement;
}
