import fs from "node:fs";
import path from "node:path";

/** Standard scheme so the renderer origin is not file://. */
export const APP_PAGE_URL = "app://local/index.html";

export function isAppPageUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === "app:" && parsed.hostname === "local" && parsed.pathname === "/index.html";
}

function real(file: string): string | null {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
}

function inside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Map an app:// URL onto a real file inside the built renderer. Symlink escapes are refused. */
export function resolveAppFile(rendererDir: string, requestUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "app:" || parsed.hostname !== "local") return null;
  let pathname = parsed.pathname;
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (pathname.includes("\0") || pathname.includes("\\")) return null;
  const parts = pathname.split("/").filter((part) => part.length > 0);
  if (parts.some((part) => part === "." || part === "..")) return null;
  const root = real(rendererDir);
  if (root === null) return null;
  const file = real(path.resolve(root, ...parts));
  if (file === null || !inside(file, root)) return null;
  try {
    if (!fs.statSync(file).isFile()) return null;
  } catch {
    return null;
  }
  return file;
}
