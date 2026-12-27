import assert from "node:assert/strict";
import test from "node:test";

import { canvasContextLost, canvasForNewSession, type CanvasLike, type ContextProbe } from "../renderer/viewer/canvas.ts";

class FakeCanvas implements CanvasLike {
  context: ContextProbe | null;
  replacedWith: FakeCanvas | null = null;

  constructor(context: ContextProbe | null) {
    this.context = context;
  }

  getContext(_contextId: "webgl2" | "webgl"): ContextProbe | null {
    return this.context;
  }

  cloneNode(): FakeCanvas {
    return new FakeCanvas(null);
  }

  replaceWith(node: never): void {
    this.replacedWith = node as FakeCanvas;
  }
}

test("a fresh canvas is reused for the first WebGL session", () => {
  const canvas = new FakeCanvas(null);
  assert.equal(canvasContextLost(canvas), false);
  assert.equal(canvasForNewSession(canvas), canvas);
  assert.equal(canvas.replacedWith, null);
});

test("a live WebGL context stays on the same canvas", () => {
  const canvas = new FakeCanvas({ isContextLost: () => false });
  assert.equal(canvasContextLost(canvas), false);
  assert.equal(canvasForNewSession(canvas), canvas);
});

test("a lost WebGL context is replaced before the next session", () => {
  const canvas = new FakeCanvas({ isContextLost: () => true });
  assert.equal(canvasContextLost(canvas), true);
  const next = canvasForNewSession(canvas);
  assert.notEqual(next, canvas);
  assert.equal(canvas.replacedWith, next);
  assert.equal(canvasContextLost(next), false);
});

test("dispose still loses the context; remount must not reuse that canvas", () => {
  const first = new FakeCanvas({ isContextLost: () => false });
  // TerrainSession.dispose() calls renderer.forceContextLoss().
  first.context = { isContextLost: () => true };
  const second = canvasForNewSession(first);
  assert.notEqual(second, first);
  assert.equal(second.getContext("webgl"), null);
});
