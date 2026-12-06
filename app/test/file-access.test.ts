import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { resolveAppFile } from "../electron/app-files.ts";
import { isAllowedAppFileUrl } from "../electron/file-access.ts";
import { workspaceRoot } from "../electron/workspace.ts";

function tempRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "m4");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "files-"));
}

test("file reads stay inside the built renderer", () => {
  const root = tempRoot();
  try {
    const renderer = path.join(root, "renderer");
    fs.mkdirSync(path.join(renderer, "assets"), { recursive: true });
    const index = path.join(renderer, "index.html");
    const script = path.join(renderer, "assets", "app.js");
    fs.writeFileSync(index, "<html></html>");
    fs.writeFileSync(script, "console.log(1)");
    const secret = path.join(root, "secret.txt");
    fs.writeFileSync(secret, "no");
    fs.symlinkSync(secret, path.join(renderer, "leak.txt"));
    assert.equal(isAllowedAppFileUrl(pathToFileURL(index).href, renderer), true);
    assert.equal(isAllowedAppFileUrl(pathToFileURL(script).href, renderer), true);
    assert.equal(isAllowedAppFileUrl(pathToFileURL(secret).href, renderer), false);
    assert.equal(isAllowedAppFileUrl(pathToFileURL(path.join(renderer, "leak.txt")).href, renderer), false);
    assert.equal(isAllowedAppFileUrl("file:///etc/hosts", renderer), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("app:// files resolve only inside the renderer", () => {
  const root = tempRoot();
  try {
    const renderer = path.join(root, "renderer");
    fs.mkdirSync(renderer, { recursive: true });
    const index = path.join(renderer, "index.html");
    fs.writeFileSync(index, "<html></html>");
    const secret = path.join(root, "secret.txt");
    fs.writeFileSync(secret, "no");
    fs.symlinkSync(secret, path.join(renderer, "leak.txt"));
    assert.equal(resolveAppFile(renderer, "app://local/index.html"), fs.realpathSync(index));
    assert.equal(resolveAppFile(renderer, "app://local/leak.txt"), null);
    assert.equal(resolveAppFile(renderer, "app://local/%2e%2e/secret.txt"), null);
    assert.equal(resolveAppFile(renderer, "app://other/index.html"), null);
    assert.equal(resolveAppFile(renderer, "file:///etc/hosts"), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
