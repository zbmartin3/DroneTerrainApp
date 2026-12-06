import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

import { RENDERER_CSP } from "./shared/csp.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

function strictCsp(): Plugin {
  return {
    name: "strict-csp",
    apply: "build",
    transformIndexHtml(html) {
      const meta = `    <meta http-equiv="Content-Security-Policy" content="${RENDERER_CSP}" />`;
      return html.replace("<head>", `<head>\n${meta}`);
    },
  };
}

export default defineConfig({
  root: path.join(here, "renderer"),
  base: "./",
  plugins: [react(), strictCsp()],
  build: {
    outDir: path.join(here, "dist/renderer"),
    emptyOutDir: true,
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
});
