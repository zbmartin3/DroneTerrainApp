import { execFileSync } from "node:child_process";
import fs from "node:fs";

import { resolveTool, withFinderToolPath } from "../../pipeline/src/tool-path.ts";

function commandExists(name: string): boolean {
  try {
    const env = withFinderToolPath();
    const resolved = resolveTool(name, env);
    fs.accessSync(resolved, fs.constants.X_OK);
    return resolved !== name || name.includes("/");
  } catch {
    return false;
  }
}

/** Installed means the OrbStack app, orb, or orbctl is present. No package manager is required. */
export function orbStackInstalled(): boolean {
  if (fs.existsSync("/Applications/OrbStack.app")) return true;
  return commandExists("orb") || commandExists("orbctl");
}

export function orbStackLooksRunning(): boolean {
  try {
    const env = withFinderToolPath();
    const output = execFileSync(resolveTool("orb", env), ["status"], { encoding: "utf8", env });
    return /Running/i.test(output);
  } catch {
    return false;
  }
}
