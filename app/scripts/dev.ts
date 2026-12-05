import { createRequire } from "node:module";
import path from "node:path";
import { spawn } from "node:child_process";

import { createServer } from "vite";

import { buildPreload, repoRootPath } from "./bundle.ts";

const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;
const repoRoot = repoRootPath();

await buildPreload();
const server = await createServer({ configFile: path.join(repoRoot, "app/vite.config.ts") });
await server.listen();
const url = server.resolvedUrls?.local?.[0];
if (url === undefined) throw new Error("The renderer server did not report a local URL.");

const child = spawn(electronPath, [path.join(repoRoot, "app/electron/bootstrap.cjs")], {
  cwd: repoRoot,
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
  stdio: "inherit",
});

const stop = (): void => {
  if (!child.killed) child.kill("SIGTERM");
  void server.close();
};

child.on("exit", () => {
  void server.close().finally(() => process.exit(0));
});
process.on("SIGINT", stop);
process.on("SIGTERM", () => {
  stop();
  process.exit(0);
});
