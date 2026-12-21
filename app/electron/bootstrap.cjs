"use strict";

const { app, dialog } = require("electron");

const headless = process.env.DRONE_TERRAIN_HEADLESS === "1";

if (headless) {
  dialog.showErrorBox = (title, content) => {
    console.error("suppressed-dialog");
    console.error(title);
    console.error(content);
  };
  if (process.platform === "darwin" && app.dock) app.dock.hide();
  if (process.platform === "darwin") app.setActivationPolicy("accessory");
}

process.on("uncaughtException", (error) => {
  console.error(error);
  app.exit(1);
});

const workspaceEnv = process.env.DRONE_TERRAIN_WORKSPACE_ROOT;
if (workspaceEnv !== undefined && workspaceEnv.trim().length > 0 && !require("node:path").isAbsolute(workspaceEnv.trim())) {
  console.error(
    `DRONE_TERRAIN_WORKSPACE_ROOT must be an absolute path; relative values are rejected because they would resolve against the process working directory (got ${JSON.stringify(workspaceEnv)})`,
  );
  process.exit(1);
} else {
  try {
    require("tsx/cjs/api").register();
    require("./main.ts");
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
}
