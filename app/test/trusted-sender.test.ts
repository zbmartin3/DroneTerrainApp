import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { isTrustedRendererUrl } from "../electron/trusted-sender.ts";
import { workspaceRoot } from "../electron/workspace.ts";

const dev = "http://127.0.0.1:5173/";

function samplePaths(): { dir: string; indexPath: string; lookalike: string } {
  const parent = path.join(workspaceRoot(), "logs", "m3");
  fs.mkdirSync(parent, { recursive: true });
  const dir = fs.mkdtempSync(path.join(parent, "renderer-url-"));
  return {
    dir,
    indexPath: path.join(dir, "app", "dist", "renderer", "index.html"),
    lookalike: path.join(dir, "qa-scratch", "fake", "app", "dist", "renderer", "index.html"),
  };
}

test("the built renderer file and the local dev server are trusted", () => {
  const sample = samplePaths();
  try {
    assert.equal(isTrustedRendererUrl(pathToFileURL(sample.indexPath).href, undefined, sample.indexPath), true);
    assert.equal(isTrustedRendererUrl("app://local/index.html", undefined, sample.indexPath), true);
    assert.equal(isTrustedRendererUrl("http://127.0.0.1:5173/index.html", dev, sample.indexPath), true);
    assert.equal(isTrustedRendererUrl("http://localhost:5173/", "http://localhost:5173", sample.indexPath), true);
  } finally {
    fs.rmSync(sample.dir, { recursive: true, force: true });
  }
});

test("a lookalike renderer path and other origins are rejected", () => {
  const sample = samplePaths();
  try {
    assert.equal(isTrustedRendererUrl(pathToFileURL(sample.lookalike).href, dev, sample.indexPath), false);
    assert.equal(isTrustedRendererUrl("app://local/assets/index.js", dev, sample.indexPath), false);
    assert.equal(isTrustedRendererUrl("app://other/index.html", dev, sample.indexPath), false);
    assert.equal(isTrustedRendererUrl("http://127.0.0.1:5173/", undefined, sample.indexPath), false);
    assert.equal(isTrustedRendererUrl("https://example.com/index.html", "https://example.com/", sample.indexPath), false);
    assert.equal(isTrustedRendererUrl(pathToFileURL(path.join(sample.dir, "index.html")).href, dev, sample.indexPath), false);
    assert.equal(isTrustedRendererUrl("not a url", dev, sample.indexPath), false);
    assert.equal(isTrustedRendererUrl("http://192.168.1.20:5173/", "http://192.168.1.20:5173/", sample.indexPath), false);
  } finally {
    fs.rmSync(sample.dir, { recursive: true, force: true });
  }
});
