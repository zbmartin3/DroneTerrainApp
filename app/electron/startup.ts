import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { startupWorkspaceFailure } from "./startup-workspace.ts";

async function start(): Promise<void> {
  const failure = startupWorkspaceFailure();
  if (failure !== null) {
    console.error(failure);
    process.exit(1);
  }

  const here = path.dirname(fileURLToPath(import.meta.url));
  const packagedMain = path.join(here, "app-main.mjs");
  if (!fs.existsSync(packagedMain)) {
    console.error("The packaged main bundle is missing.");
    process.exit(1);
  }
  const nextModule = packagedMain;

  try {
    await import(pathToFileURL(nextModule).href);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  }
}

void start();
