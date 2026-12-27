import { execFileSync } from "node:child_process";

import { resolveTool, withFinderToolPath } from "../../pipeline/src/tool-path.ts";

export interface EngineStatus {
  readonly orb: "running" | "stopped" | "unknown";
  readonly container: "running" | "exited" | "missing" | "unknown";
  readonly label: string;
}

function captured(error: unknown): string {
  if (typeof error !== "object" || error === null) return "";
  const stdout = "stdout" in error ? String(error.stdout ?? "") : "";
  const stderr = "stderr" in error ? String(error.stderr ?? "") : "";
  const message = error instanceof Error ? error.message : "";
  return `${stdout}\n${stderr}\n${message}`;
}

/** Read OrbStack and the NodeODM container without starting either one. */
export function readEngineStatus(): EngineStatus {
  const env = withFinderToolPath();
  let orb: EngineStatus["orb"] = "unknown";
  try {
    const output = execFileSync(resolveTool("orb", env), ["status"], { encoding: "utf8", env });
    orb = /Running/i.test(output) ? "running" : "stopped";
  } catch (error) {
    const text = captured(error);
    if (/Running/i.test(text)) orb = "running";
    else if (/Stopped/i.test(text) || /ENOENT|not found/i.test(text)) orb = "stopped";
    else orb = "unknown";
  }

  let container: EngineStatus["container"] = "unknown";
  if (orb === "running") {
    try {
      const listed = execFileSync(
        resolveTool("docker", env),
        ["ps", "-a", "--filter", "name=nodeodm", "--format", "{{.Status}}"],
        { encoding: "utf8", env },
      );
      const line = listed.trim().split("\n").find((item) => item.length > 0) ?? "";
      if (line === "") container = "missing";
      else if (/^Up\b/i.test(line)) container = "running";
      else container = "exited";
    } catch {
      container = "unknown";
    }
  }

  const orbText =
    orb === "running" ? "OrbStack is running" : orb === "stopped" ? "OrbStack is stopped" : "OrbStack status is unknown";
  const engineText =
    container === "running"
      ? "The processing engine is running"
      : container === "exited" || container === "missing"
        ? "The processing engine is stopped"
        : "The processing engine was not checked";
  const label = orb === "running" ? `${orbText}. ${engineText}.` : `${orbText}.`;
  return { orb, container, label };
}
