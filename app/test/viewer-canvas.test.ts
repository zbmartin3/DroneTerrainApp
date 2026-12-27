import assert from "node:assert/strict";
import test from "node:test";

import { attachSessionCanvas, detachSessionCanvas, type CanvasDocument, type SessionCanvas, type SessionStage } from "../renderer/viewer/canvas.ts";

class FakeCanvas implements SessionCanvas {
  parentElement: SessionStage | null = null;
  attrs = new Map<string, string>();
  getContextCalls = 0;

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getContext(): null {
    this.getContextCalls += 1;
    return null;
  }

  remove(): void {
    this.parentElement = null;
  }
}

class FakeStage implements SessionStage {
  children: FakeCanvas[] = [];

  replaceChildren(...nodes: never[]): void {
    const canvas = nodes[0] as unknown as FakeCanvas;
    this.children = [canvas];
    canvas.parentElement = this;
  }

  contains(canvas: never): boolean {
    return this.children.includes(canvas as unknown as FakeCanvas);
  }
}

function fakeDocument(created: FakeCanvas[]): CanvasDocument {
  return {
    createElement: () => {
      const canvas = new FakeCanvas();
      created.push(canvas);
      return canvas;
    },
  };
}

test("a session canvas is created without probing WebGL attributes", () => {
  const stage = new FakeStage();
  const created: FakeCanvas[] = [];
  const canvas = attachSessionCanvas(stage, fakeDocument(created)) as FakeCanvas;
  assert.equal(canvas.getContextCalls, 0);
  assert.equal(canvas.attrs.get("data-testid"), "terrain-canvas");
  assert.equal(stage.children.length, 1);
  detachSessionCanvas(stage, canvas);
  assert.equal(canvas.parentElement, null);
});

test("a remount replaces the previous session canvas instead of reusing it", () => {
  const stage = new FakeStage();
  const created: FakeCanvas[] = [];
  const first = attachSessionCanvas(stage, fakeDocument(created)) as FakeCanvas;
  detachSessionCanvas(stage, first);
  const second = attachSessionCanvas(stage, fakeDocument(created)) as FakeCanvas;
  assert.notEqual(second, first);
  assert.equal(created.length, 2);
  assert.equal(first.getContextCalls, 0);
  assert.equal(second.getContextCalls, 0);
  assert.equal(stage.children[0], second);
});
