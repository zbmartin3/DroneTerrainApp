import { session } from "electron";

import { isAllowedAppFileUrl } from "./file-access.ts";

/** Cancel file:// loads that are not the built renderer. The page itself is app://. */
export function installFileLoadGuard(rendererDir: string): void {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["file://*/*"] }, (details, callback) => {
    callback({ cancel: !isAllowedAppFileUrl(details.url, rendererDir) });
  });
}
