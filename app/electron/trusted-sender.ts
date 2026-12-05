/**
 * Renderer IPC is accepted only from this app's own window.
 * file: the built renderer. http: the Vite dev server on localhost.
 */
export function isTrustedRendererUrl(url: string, devServerUrl: string | undefined): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === "file:") {
    let pathname = parsed.pathname;
    try {
      pathname = decodeURIComponent(pathname);
    } catch {
      return false;
    }
    return pathname.endsWith("/app/dist/renderer/index.html");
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
