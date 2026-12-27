import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { readGeminiSlot } from "../electron/ai-provider.ts";
import { workspaceRoot } from "../electron/workspace.ts";

function scratchRoot(): string {
  const root = path.join(workspaceRoot(), "logs", "post-v1", "design-realism");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "ai-slot-"));
}

test("Gemini slot is unconfigured when neither the environment nor the local file has a key", () => {
  const root = scratchRoot();
  try {
    const slot = readGeminiSlot({}, root);
    assert.deepEqual(slot, { configured: false });
    assert.equal("key" in slot, false);
    assert.equal(JSON.stringify(slot).includes("gemini"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Gemini slot reports configured from GEMINI_API_KEY without exposing the key", () => {
  const root = scratchRoot();
  const secret = "test-gemini-slot-not-a-real-key";
  try {
    const slot = readGeminiSlot({ GEMINI_API_KEY: secret }, root);
    assert.deepEqual(slot, { configured: true });
    const dumped = JSON.stringify(slot);
    assert.equal(dumped.includes(secret), false);
    assert.equal(dumped.includes("GEMINI"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Gemini slot reads runtime/ai-provider.json when the environment key is unset", () => {
  const root = scratchRoot();
  const secret = "file-gemini-slot-not-a-real-key";
  try {
    fs.mkdirSync(path.join(root, "runtime"), { recursive: true });
    fs.writeFileSync(path.join(root, "runtime", "ai-provider.json"), JSON.stringify({ gemini_api_key: secret }));
    const slot = readGeminiSlot({}, root);
    assert.deepEqual(slot, { configured: true });
    assert.equal(JSON.stringify(slot).includes(secret), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("runtime/ai-provider.json stays gitignored", () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
  assert.match(gitignore, /^runtime\/$/m);
});
