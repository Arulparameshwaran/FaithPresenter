import { BrowserWindow, screen } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRenderer } from "../config/renderer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * One fullscreen window per connected display — every screen shows the
 * same presentation (all windows receive the same state broadcast).
 */
export async function createDisplayWindows() {
  const windows = [];
  for (const display of screen.getAllDisplays()) {
    const window = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      title: "Presentation Display",
      autoHideMenuBar: true,
      show: true,
      fullscreen: true,
      backgroundColor: "#000000",
      webPreferences: {
        preload: path.join(__dirname, "../preload/preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    await loadRenderer(window, "display");
    windows.push(window);
  }
  return windows;
}
