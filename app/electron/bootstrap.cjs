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

try {
  require("tsx/cjs/api").register();
  require("./startup.ts");
} catch (error) {
  console.error(error);
  app.exit(1);
}
