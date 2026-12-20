import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build, type Plugin } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * The bundle's import.meta.url is the output file, so compose.yaml is copied
 * beside main.cjs and the path constant is rewritten only in that build.
 * pipeline/src/paths.ts on disk is not edited.
 */
function composeBesideBundle(): Plugin {
  return {
    name: "compose-beside-bundle",
    setup(build) {
      build.onLoad({ filter: /pipeline\/src\/paths\.ts$/ }, async (args) => {
        const source = await fs.promises.readFile(args.path, "utf8");
        const needle = 'export const COMPOSE_FILE = path.resolve(HERE, "../compose.yaml");';
        if (!source.includes(needle)) {
          throw new Error("pipeline compose path was not found; the bundle cannot locate compose.yaml");
        }
        return {
          contents: source.replace(needle, 'export const COMPOSE_FILE = path.resolve(HERE, "compose.yaml");'),
          loader: "ts",
        };
      });
    },
  };
}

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

/** Precompile Electron main and the pipeline modules it imports. ESM keeps import.meta.url. */
export async function buildMain(): Promise<void> {
  const outfile = path.join(repoRoot, "app/dist/main.mjs");
  await build({
    entryPoints: [path.join(repoRoot, "app/electron/main.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["electron"],
    sourcemap: true,
    logLevel: "info",
    plugins: [composeBesideBundle()],
  });
  fs.copyFileSync(path.join(repoRoot, "pipeline/compose.yaml"), path.join(repoRoot, "app/dist/compose.yaml"));
  fs.rmSync(path.join(repoRoot, "app/dist/main.cjs"), { force: true });
  fs.rmSync(path.join(repoRoot, "app/dist/main.cjs.map"), { force: true });
}

export function repoRootPath(): string {
  return repoRoot;
}
