import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { startupWorkspaceFailure } from "./startup-workspace.ts";

const failure = startupWorkspaceFailure();
if (failure !== null) {
  console.error(failure);
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const packagedMain = path.join(here, "app-main.mjs");
const nextModule = fs.existsSync(packagedMain) ? packagedMain : path.join(here, "main.ts");

try {
  await import(pathToFileURL(nextModule).href);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
}
