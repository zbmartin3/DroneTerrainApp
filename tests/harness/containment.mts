import { execFileSync } from "node:child_process";

const FORBIDDEN_EXTENSION = /\.(?:jpe?g|glb|dmg)$/i;
const FORBIDDEN_SEGMENTS = new Set(["runtime", "fixtures", "builds", "logs"]);

/**
 * `app/` is the Electron package and is allowed.
 * A path segment that ends in `.app` is a bundle and is not.
 */
export function gitPathViolation(file: string): string | null {
  const normalized = file.replace(/\\/g, "/");
  if (FORBIDDEN_EXTENSION.test(normalized)) {
    return `tracked file has a forbidden extension: ${normalized}`;
  }
  for (const segment of normalized.split("/")) {
    if (segment.toLowerCase().endsWith(".app")) {
      return `tracked path is an .app bundle: ${normalized}`;
    }
    if (FORBIDDEN_SEGMENTS.has(segment)) {
      return `tracked path enters ${segment}/: ${normalized}`;
    }
  }
  return null;
}

export function gitLsFiles(repo: string): string[] {
  const output = execFileSync("git", ["ls-files", "-z"], { cwd: repo, encoding: "utf8" });
  return output.split("\0").filter((file) => file.length > 0);
}

export function gitStatusPorcelain(repo: string): string {
  return execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" });
}

export function gitCheckIgnore(
  repo: string,
  spec: string,
): { readonly ignored: boolean; readonly detail: string } {
  try {
    const output = execFileSync("git", ["check-ignore", "-v", "--no-index", "--", spec], {
      cwd: repo,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ignored: true, detail: output.trim() };
  } catch (error) {
    const failed = error as { stdout?: string | Buffer; stderr?: string | Buffer };
    const stdout = typeof failed.stdout === "string" ? failed.stdout : (failed.stdout?.toString("utf8") ?? "");
    const stderr = typeof failed.stderr === "string" ? failed.stderr : (failed.stderr?.toString("utf8") ?? "");
    return { ignored: false, detail: `${stdout}${stderr}`.trim() };
  }
}
