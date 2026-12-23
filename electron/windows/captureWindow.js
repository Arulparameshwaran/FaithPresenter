import { BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRenderer } from "../config/renderer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const appIcon = path.join(__dirname, "../assets/logo.png");

function streamWindowWebPreferences() {
  return {
    preload: path.join(__dirname, "../preload/preload.cjs"),
    contextIsolation: true,
    nodeIntegration: false,
    // capturePage + the stage must stay realtime even when the window is
    // unfocused or occluded.
    backgroundThrottling: false,
  };
}

/**
 * Hidden 1280x720 window rendering the independent `streamLive` program
 * (Verses or Lyrics on air for the stream only). Used as the FFmpeg frame
 * source for "program" streaming so stream output never mirrors whatever
 * the local displays happen to show. Receives the same presenter/media
 * state broadcasts as real displays.
 */
export async function createStreamCaptureWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 720,
    show: false,
    autoHideMenuBar: true,
    title: "Stream Capture",
    icon: appIcon,
    backgroundColor: "#000000",
    webPreferences: streamWindowWebPreferences(),
  });
  await loadRenderer(window, "stream");
  return window;
}

/** Hidden renderer for the independent Local Live program capture target. */
export async function createLocalLiveCaptureWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 720,
    show: false,
    autoHideMenuBar: true,
    title: "Local Live Capture",
    icon: appIcon,
    backgroundColor: "#000000",
    webPreferences: streamWindowWebPreferences(),
  });
  await loadRenderer(window, "media-live");
  return window;
}

/**
 * User-toggleable "Stream Live" program monitor — the SAME `?window=stream`
 * renderer as the hidden capture window (DisplayLayout program="streamLive"),
 * just visible. capturePage() works on it identically, so while it is open
 * it doubles as the FFmpeg frame source and the hidden capture window is
 * not needed. Closing it falls back to the hidden capture path.
 */
export async function createStreamLiveWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 720,
    show: true,
    autoHideMenuBar: true,
    title: "Stream Live",
    icon: appIcon,
    backgroundColor: "#000000",
    webPreferences: streamWindowWebPreferences(),
  });
  await loadRenderer(window, "stream");
  return window;
}
