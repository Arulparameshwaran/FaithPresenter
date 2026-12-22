import { BrowserWindow, session } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SEARCH_PARTITION = "persist:songsearch";
let searchWindow = null;
let uaConfigured = false;

function ensureSearchSession() {
  if (uaConfigured) return;
  uaConfigured = true;
  const ses = session.fromPartition(SEARCH_PARTITION);
  // Chrome-like UA so search engines don't bot-check the Electron default.
  ses.setUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  );
}

/**
 * Open (or reuse) the in-app song-search popup and navigate it to `url`.
 * Singleton — repeated searches reuse the same window so session/cookies
 * persist between lookups.
 */
export async function openSongSearch(url) {
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
  ensureSearchSession();

  if (searchWindow && !searchWindow.isDestroyed()) {
    await searchWindow.loadURL(url);
    searchWindow.focus();
    return;
  }

  searchWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 640,
    minHeight: 480,
    autoHideMenuBar: true,
    title: "Song Search",
    icon: path.join(__dirname, "../assets/logo.png"),
    backgroundColor: "#1e1e1e",
    webPreferences: {
      preload: path.join(__dirname, "../preload/searchPreload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      partition: SEARCH_PARTITION,
    },
  });
  searchWindow.on("closed", () => {
    searchWindow = null;
  });
  await searchWindow.loadURL(url);
  searchWindow.focus();
}

/** Close the popup if open — frees its renderer process (~100 MB RAM). */
export function closeSongSearch() {
  if (searchWindow && !searchWindow.isDestroyed()) {
    searchWindow.close();
  }
  searchWindow = null;
}
