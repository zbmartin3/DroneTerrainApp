import { execFileSync } from "node:child_process";
import fs from "node:fs";

function commandExists(name: string): boolean {
  try {
    execFileSync("/usr/bin/which", [name], { stdio: "ignore" });
    return true;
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
    const output = execFileSync("orb", ["status"], { encoding: "utf8" });
    return /Running/i.test(output);
  } catch {
    return false;
  }
}
