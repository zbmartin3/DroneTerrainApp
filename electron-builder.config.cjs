const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = __dirname;

/**
 * arm64 app and disk image. Output stays in the workspace builds directory.
 * identity "-" is an ad-hoc signature (no Apple certificate, no notarization).
 */
module.exports = {
  appId: "com.droneterrain.desktop",
  productName: "DroneTerrainApp",
  executableName: "DroneTerrainApp",
  electronVersion: "45.5.0",
  electronDist: path.join(root, "node_modules", "electron", "dist"),
  npmRebuild: false,
  asar: false,
  directories: {
    // The repo has an app/ workspace. "." keeps the root package as the Electron app
    // so pipeline/ and the built renderer stay beside the main process.
    app: ".",
    output: path.join(os.homedir(), "Documents", "AI Projects", "DroneTerrainApp", "builds"),
  },
  extraMetadata: {
    main: "app/dist/main.mjs",
    type: "module",
  },
  files: [
    "package.json",
    "app/package.json",
    "app/dist/**/*",
    "!**/*.map",
    "!**/.DS_Store",
    "!**/node_modules/**",
  ],
  mac: {
    target: [
      { target: "dir", arch: ["arm64"] },
      { target: "dmg", arch: ["arm64"] },
    ],
    category: "public.app-category.photography",
    identity: "-",
    notarize: false,
    gatekeeperAssess: false,
    hardenedRuntime: false,
  },
  afterPack(context) {
    const appName = `${context.packager.appInfo.productFilename}.app`;
    const resources = path.join(context.appOutDir, appName, "Contents", "Resources");
    fs.rmSync(path.join(resources, "default_app.asar"), { force: true });
  },
};
