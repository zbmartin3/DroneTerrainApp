import fs from "node:fs";
import path from "node:path";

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

/** True only when a file URL realpaths into the built renderer directory. */
export function isAllowedAppFileUrl(url: string, rendererDir: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "file:") return false;
  let pathname = parsed.pathname;
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (pathname.includes("\0")) return false;
  const root = real(rendererDir);
  const file = real(pathname);
  if (root === null || file === null) return false;
  return inside(file, root);
}
