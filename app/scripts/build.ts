import path from "node:path";

import { build } from "vite";

import { buildPreload, repoRootPath } from "./bundle.ts";

await buildPreload();
await build({ configFile: path.join(repoRootPath(), "app/vite.config.ts") });
