import assert from "node:assert/strict";
import test from "node:test";

import { isTrustedRendererUrl } from "../electron/trusted-sender.ts";

const dev = "http://127.0.0.1:5173/";

test("the built renderer file and the local dev server are trusted", () => {
  assert.equal(
    isTrustedRendererUrl("file:///Users/zmartin/Documents/DroneTerrainApp/repo/app/dist/renderer/index.html", undefined),
    true,
  );
  assert.equal(isTrustedRendererUrl("http://127.0.0.1:5173/index.html", dev), true);
  assert.equal(isTrustedRendererUrl("http://localhost:5173/", "http://localhost:5173"), true);
});

test("other origins and files are rejected", () => {
  assert.equal(isTrustedRendererUrl("http://127.0.0.1:5173/", undefined), false);
  assert.equal(isTrustedRendererUrl("https://example.com/index.html", "https://example.com/"), false);
  assert.equal(isTrustedRendererUrl("file:///tmp/index.html", dev), false);
  assert.equal(isTrustedRendererUrl("not a url", dev), false);
  assert.equal(isTrustedRendererUrl("http://192.168.1.20:5173/", "http://192.168.1.20:5173/"), false);
});
