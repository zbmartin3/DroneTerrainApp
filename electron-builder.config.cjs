const os = require("node:os");
const path = require("node:path");

const root = __dirname;

/**
 * Unsigned arm64 app and disk image. Output stays in the workspace builds
 * directory. identity null and CSC_IDENTITY_AUTO_DISCOVERY=false skip signing.
 * Notarization is off. No paid Apple account is used.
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
    output: path.join(os.homedir(), "Documents", "DroneTerrainApp", "builds"),
  },
  extraMetadata: {
    main: "app/electron/bootstrap.cjs",
  },
  files: [
    "package.json",
    "app/package.json",
    "app/electron/**/*",
    "app/dist/**/*",
    "app/shared/**/*",
    "pipeline/package.json",
    "pipeline/src/**/*",
    "pipeline/compose.yaml",
    "!**/*.map",
    "!**/.DS_Store",
  ],
  mac: {
    target: [
      { target: "dir", arch: ["arm64"] },
      { target: "dmg", arch: ["arm64"] },
    ],
    category: "public.app-category.photography",
    identity: null,
    notarize: false,
    gatekeeperAssess: false,
    hardenedRuntime: false,
  },
};
