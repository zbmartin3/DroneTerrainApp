import { protocol } from "electron";
import fs from "node:fs";
import { Readable } from "node:stream";

import { resolveTerrainModel } from "./terrain-files.ts";

/** Must run before the app is ready. `app` is the page origin. `terrain` is the model. */
export function registerTerrainScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: "app",
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
    {
      scheme: "terrain",
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        bypassCSP: true,
      },
    },
  ]);
}

/** Serves only `runtime/jobs/<id>/model.glb`. */
export function registerTerrainProtocol(jobsDir: string): void {
  protocol.handle("terrain", (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    const resolved = resolveTerrainModel(jobsDir, request.url);
    if (!resolved.ok) return new Response("Not found", { status: resolved.status });
    const size = fs.statSync(resolved.file).size;
    const headers = {
      "Content-Type": "model/gltf-binary",
      "Content-Length": String(size),
      "Access-Control-Allow-Origin": "*",
    };
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });
    const stream = Readable.toWeb(fs.createReadStream(resolved.file)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  });
}
