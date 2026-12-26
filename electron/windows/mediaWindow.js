import { BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRenderer } from "../config/renderer.js";
import { hardenAppWindow } from "./hardening.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const appIcon = path.join(__dirname, "../assets/logo.png");

function mediaWebPreferences() {
  return {
    preload: path.join(__dirname, "../preload/preload.cjs"),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  };
}

/** Dedicated control window for the media/stage presenter (layers, preview, live outputs). */
export async function createMediaControlWindow() {
  const window = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1100,
    minHeight: 700,
    autoHideMenuBar: true,
    title: "FaithPresenter — Media",
    icon: appIcon,
    backgroundColor: "#1e1e1e",
    webPreferences: mediaWebPreferences(),
  });
  hardenAppWindow(window);
  await loadRenderer(window, "media");
  return window;
}

/** Optional pop-out preview monitor (draft composition). */
export async function createPreviewWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 640,
    minHeight: 360,
    autoHideMenuBar: true,
    title: "Media Preview",
    icon: appIcon,
    backgroundColor: "#000000",
    webPreferences: mediaWebPreferences(),
  });
  hardenAppWindow(window);
  await loadRenderer(window, "media-preview");
  return window;
}

/**
 * Optional pop-out program monitor. Windowed = clean OBS "window capture"
 * target; can be sent fullscreen on a display for confidence monitoring.
 */
export async function createLiveWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 640,
    minHeight: 360,
    autoHideMenuBar: true,
    title: "Media Local Live",
    icon: appIcon,
    backgroundColor: "#000000",
    webPreferences: mediaWebPreferences(),
  });
  hardenAppWindow(window);
  await loadRenderer(window, "media-live");
  return window;
}
