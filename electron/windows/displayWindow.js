import { BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRenderer } from "../config/renderer.js";
import { hardenAppWindow } from "./hardening.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * One fullscreen window for a single display — shows the same presentation
 * state as every other display window (all receive the same broadcast).
 */
export async function createDisplayWindow(display) {
  const window = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    title: "Presentation Display",
    icon: path.join(__dirname, "../assets/logo.png"),
    autoHideMenuBar: true,
    show: true,
    fullscreen: true,
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "../preload/preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  hardenAppWindow(window);
  await loadRenderer(window, "display");
  return window;
}
