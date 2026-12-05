import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export async function buildPreload(): Promise<void> {
  await build({
    entryPoints: [path.join(repoRoot, "app/electron/preload.ts")],
    outfile: path.join(repoRoot, "app/dist/preload.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    sourcemap: true,
    logLevel: "info",
  });
}

export function repoRootPath(): string {
  return repoRoot;
}
