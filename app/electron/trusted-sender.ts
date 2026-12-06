import fs from "node:fs";
import path from "node:path";

import { isAppPageUrl } from "./app-files.ts";

/**
 * Renderer IPC is accepted only from this app's own window.
 * app: the packaged and built page. file: the exact built renderer index.
 * http: the Vite dev server on localhost.
 */
export function isTrustedRendererUrl(
  url: string,
  devServerUrl: string | undefined,
  rendererIndexPath: string,
): boolean {
  if (isAppPageUrl(url)) return true;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === "file:") {
    if (rendererIndexPath.length === 0 || !path.isAbsolute(rendererIndexPath)) return false;
    let pathname = parsed.pathname;
    try {
      pathname = decodeURIComponent(pathname);
    } catch {
      return false;
    }
    return exactFilePath(pathname) === exactFilePath(rendererIndexPath);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (devServerUrl === undefined || devServerUrl.trim() === "") return false;
  let dev: URL;
  try {
    dev = new URL(devServerUrl);
  } catch {
    return false;
  }
  if (dev.protocol !== "http:" && dev.protocol !== "https:") return false;
  if (dev.hostname !== "127.0.0.1" && dev.hostname !== "localhost") return false;
  return parsed.origin === dev.origin;
}

function exactFilePath(file: string): string {
  const resolved = path.resolve(file);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}
