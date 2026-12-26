import { BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRenderer } from "../config/renderer.js";
import { hardenAppWindow } from "./hardening.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const appIcon = path.join(__dirname, "../assets/logo.png");

function streamWindowWebPreferences() {
  return {
    preload: path.join(__dirname, "../preload/preload.cjs"),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    // capturePage + the stage must stay realtime even when the window is
    // unfocused or occluded.
    backgroundThrottling: false,
  };
}

/**
 * FFmpeg capture windows render OFFSCREEN: `show:false` alone gets no
 * compositor BeginFrames on modern Chromium (rAF stalls, capturePage
 * starves ffmpeg), and a shown-but-transparent window is unreliable on
 * Wayland compositors (opacity hints are often ignored → a giant "extra"
 * window appears on screen). Offscreen rendering paints to a software
 * surface with no mapped window at all — invisible on every platform —
 * and startPainting() drives frame production explicitly.
 */
function offscreenWebPreferences() {
  return { ...streamWindowWebPreferences(), offscreen: true };
}

// webContents → { image: latest painted NativeImage, serial: paint count }
// The serial increments on every 'paint' event, so consumers can tell an
// unchanged frame (serial stable) from a new one without re-encoding.
const latestFrames = new WeakMap();

async function loadOffscreenRenderer(window, windowtype) {
  const wc = window.webContents;
  // 'paint' is the documented offscreen frame path — capturePage() on
  // offscreen contents can hang intermittently, which would stall the
  // ffmpeg frame pump forever (busy flag never clears).
  wc.on("paint", (_e, _dirty, image) => {
    const prev = latestFrames.get(wc);
    latestFrames.set(wc, { image, serial: (prev?.serial || 0) + 1 });
  });
  await loadRenderer(window, windowtype);
  wc.startPainting();
  hardenAppWindow(window);
}

/**
 * Frame source for the ffmpeg pump. Offscreen contents serve the latest
 * 'paint' image (waiting briefly for the first one); visible windows —
 * e.g. the toggleable Stream Live monitor — still use capturePage().
 * Returns null when no frame is available in time (pump skips the slot).
 */
export function captureFrame(wc) {
  return captureFrameMeta(wc).then((meta) => meta?.image || null);
}

/**
 * Like captureFrame but also returns the paint `serial` — a monotonically
 * increasing counter bumped on every offscreen 'paint' event. Two reads
 * with the same serial guarantee identical pixels, letting frame pumps skip
 * re-encoding (JPEG) static slides. Visible windows return serial null —
 * capturePage() gives no change signal, so every frame counts as new.
 */
export function captureFrameMeta(wc) {
  if (!wc || wc.isDestroyed()) return Promise.resolve(null);
  if (typeof wc.isOffscreen !== "function" || !wc.isOffscreen()) {
    return wc.capturePage().then((image) => ({ image, serial: null }));
  }
  const cached = latestFrames.get(wc);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      wc.removeListener("paint", onPaint);
      resolve(null);
    }, 500);
    const onPaint = (_e, _dirty, image) => {
      clearTimeout(timer);
      wc.removeListener("paint", onPaint);
      const prev = latestFrames.get(wc);
      const serial = (prev?.serial || 0) + 1;
      latestFrames.set(wc, { image, serial });
      resolve({ image, serial });
    };
    wc.on("paint", onPaint);
  });
}

/**
 * Hidden 1280x720 window rendering the independent `streamLive` program
 * (Verses or Lyrics on air for the stream only). Used as the FFmpeg frame
 * source for "program" streaming so stream output never mirrors whatever
 * the local displays happen to show. Receives the same presenter/media
 * state broadcasts as real displays.
 */
export async function createStreamCaptureWindow({ width = 1280, height = 720 } = {}) {
  const window = new BrowserWindow({
    width,
    height,
    show: false,
    autoHideMenuBar: true,
    title: "Stream Capture",
    icon: appIcon,
    backgroundColor: "#000000",
    webPreferences: offscreenWebPreferences(),
  });
  await loadOffscreenRenderer(window, "stream");
  return window;
}

/**
 * Hidden offscreen renderer for the independent Local Live program capture
 * target. Same constraints as the stream capture window: `show:false`
 * alone gets no compositor BeginFrames, so it must render offscreen and
 * serve frames through captureFrame().
 */
export async function createLocalLiveCaptureWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 720,
    show: false,
    autoHideMenuBar: true,
    title: "Local Live Capture",
    icon: appIcon,
    backgroundColor: "#000000",
    webPreferences: offscreenWebPreferences(),
  });
  await loadOffscreenRenderer(window, "media-live");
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
  hardenAppWindow(window);
  await loadRenderer(window, "stream");
  return window;
}
