import path from "node:path";

import { build } from "vite";

import { buildMain, buildPreload, repoRootPath } from "./bundle.ts";

await buildPreload();
await buildMain();
await build({ configFile: path.join(repoRootPath(), "app/vite.config.ts") });
