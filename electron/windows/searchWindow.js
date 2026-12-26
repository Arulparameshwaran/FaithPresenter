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
  // This window renders ARBITRARY external websites. It gets no app
  // permissions of any kind — camera, mic, geolocation, notifications,
  // everything is refused on its dedicated session.
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
}

/** True when `wc` belongs to the song-search popup window. */
export function isSearchWebContents(wc) {
  return !!searchWindow && !searchWindow.isDestroyed() && wc === searchWindow.webContents;
}

/**
 * loadURL that tolerates ERR_ABORTED: search engines routinely abort a
 * document load mid-flight (e.g. google.com/goto redirect stubs), which
 * rejects the loadURL promise even though the window is perfectly usable.
 * Real failures still propagate.
 */
async function loadSearchUrl(win, url) {
  try {
    await win.loadURL(url);
  } catch (err) {
    if (err?.code === "ERR_ABORTED" || err?.errno === -3) return;
    throw err;
  }
}

function isHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Open (or reuse) the in-app song-search popup and navigate it to `url`.
 * Singleton — repeated searches reuse the same window so session/cookies
 * persist between lookups.
 *
 * The window is deliberately isolated from the app: sandboxed renderer,
 * context isolation, no Node, navigation restricted to http(s), popups
 * denied, and its session refuses every permission. Its only bridge to the
 * app is the search:importLyrics channel, which main.js accepts solely
 * from this window's webContents.
 */
export async function openSongSearch(url) {
  if (typeof url !== "string" || !isHttpUrl(url)) return;
  ensureSearchSession();

  if (searchWindow && !searchWindow.isDestroyed()) {
    await loadSearchUrl(searchWindow, url);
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
      sandbox: true,
      partition: SEARCH_PARTITION,
    },
  });
  const wc = searchWindow.webContents;
  // Popups and webviews are refused; in-window navigation stays on http(s)
  // so search sites keep working but can never reach file:/javascript:/data:.
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (event, target) => {
    if (!isHttpUrl(target)) event.preventDefault();
  });
  wc.on("will-attach-webview", (event) => event.preventDefault());
  searchWindow.on("closed", () => {
    searchWindow = null;
  });
  await loadSearchUrl(searchWindow, url);
  searchWindow.focus();
}

/** Close the popup if open — frees its renderer process (~100 MB RAM). */
export function closeSongSearch() {
  if (searchWindow && !searchWindow.isDestroyed()) {
    searchWindow.close();
  }
  searchWindow = null;
}
