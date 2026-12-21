import fs from "node:fs";
import path from "node:path";

import { workspaceRoot } from "./workspace.ts";

const PROVIDER_FILE = "ai-provider.json";

export interface GeminiSlot {
  readonly configured: boolean;
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function keyFromFile(root: string): boolean {
  const file = path.join(root, "runtime", PROVIDER_FILE);
  let listed: fs.Stats;
  try {
    listed = fs.lstatSync(file);
  } catch {
    return false;
  }
  if (listed.isSymbolicLink() || !listed.isFile()) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null) return false;
  const record = parsed as Record<string, unknown>;
  return nonempty(record.gemini_api_key) || nonempty(record.GEMINI_API_KEY);
}

/**
 * Optional Gemini slot. The key itself is never returned, logged, or stored
 * on the snapshot. Environment wins over the local file.
 */
export function readGeminiSlot(
  env: NodeJS.ProcessEnv = process.env,
  root: string = workspaceRoot(),
): GeminiSlot {
  if (nonempty(env.GEMINI_API_KEY)) return { configured: true };
  return { configured: keyFromFile(root) };
}
