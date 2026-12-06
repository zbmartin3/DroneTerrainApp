import { protocol } from "electron";
import fs from "node:fs";
import path from "node:path";

import { RENDERER_CSP } from "../shared/csp.ts";
import { resolveAppFile } from "./app-files.ts";

function contentType(file: string): string {
  switch (path.extname(file).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
    case ".map":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".wasm":
      return "application/wasm";
    case ".woff2":
      return "font/woff2";
    default:
      return "application/octet-stream";
  }
}

/** Serves the built renderer from app://local and attaches the page CSP. */
export function registerAppProtocol(rendererDir: string): void {
  protocol.handle("app", (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    const file = resolveAppFile(rendererDir, request.url);
    if (file === null) return new Response("Not found", { status: 404 });
    const headers: Record<string, string> = {
      "Content-Type": contentType(file),
      "X-Content-Type-Options": "nosniff",
    };
    if (file.endsWith(".html")) headers["Content-Security-Policy"] = RENDERER_CSP;
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });
    return new Response(fs.readFileSync(file), { status: 200, headers });
  });
}
