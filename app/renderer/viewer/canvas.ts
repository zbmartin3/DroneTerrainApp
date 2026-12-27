export interface SessionCanvas {
  setAttribute(name: string, value: string): void;
  remove(): void;
  parentElement: SessionStage | null;
}

export interface SessionStage {
  replaceChildren(...nodes: never[]): void;
  contains(canvas: never): boolean;
}

export interface CanvasDocument {
  createElement(tag: "canvas"): SessionCanvas;
}

/**
 * TerrainViewer owns the stage and creates a fresh canvas for every session.
 * A disposed canvas cannot host another WebGLRenderer, and probing getContext
 * on a fresh canvas would lock default attributes before Three.js asks for
 * antialias, alpha: false, and high-performance.
 */
export function attachSessionCanvas(stage: SessionStage, doc: CanvasDocument): SessionCanvas {
  const canvas = doc.createElement("canvas");
  canvas.setAttribute("data-testid", "terrain-canvas");
  stage.replaceChildren(canvas as never);
  return canvas;
}

export function detachSessionCanvas(stage: SessionStage | null, canvas: SessionCanvas): void {
  if (stage === null || canvas.parentElement === stage || stage.contains(canvas as never)) canvas.remove();
}
