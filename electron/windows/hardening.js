import { isAppRendererUrl } from "../config/renderer.js";

/**
 * Navigation + popup lockdown shared by every app window (control,
 * displays, media monitors, ffmpeg capture windows).
 *
 *  - window.open / target=_blank are always denied — external links must
 *    go through app:openExternal, which validates the URL first.
 *  - In-page navigation is restricted to our own renderer document, so a
 *    compromised renderer cannot be steered to an attacker page that would
 *    inherit the preload bridge.
 *  - <webview> tags are refused outright (none are used).
 */
export function hardenAppWindow(win) {
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (event, url) => {
    if (!isAppRendererUrl(url)) event.preventDefault();
  });
  wc.on("will-attach-webview", (event) => event.preventDefault());
}
