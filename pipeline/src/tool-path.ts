import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Finder-launched apps inherit a short PATH that omits Homebrew, /usr/local, and OrbStack. */
export function finderToolPathDirs(homeDir: string = os.homedir()): string[] {
  return ["/usr/local/bin", "/opt/homebrew/bin", path.join(homeDir, ".orbstack", "bin")];
}

export function withFinderToolPath(
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): NodeJS.ProcessEnv {
  const extras = finderToolPathDirs(homeDir);
  const current = (env.PATH ?? "").split(path.delimiter).filter((part) => part.length > 0);
  const merged: string[] = [];
  for (const part of [...extras, ...current]) {
    if (!merged.includes(part)) merged.push(part);
  }
  return { ...env, PATH: merged.join(path.delimiter) };
}

export function resolveTool(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string {
  if (command.includes("/") || command.includes("\\")) return command;
  const search = withFinderToolPath(env, homeDir).PATH ?? "";
  for (const dir of search.split(path.delimiter)) {
    if (dir.length === 0) continue;
    const candidate = path.join(dir, command);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Keep looking through the augmented PATH.
    }
  }
  return command;
}

export function isOrbOrDockerCommand(command: string): boolean {
  const base = path.basename(command);
  return base === "orb" || base === "orbctl" || base === "docker" || base === "docker-compose";
}
