import { app, BrowserWindow, ipcMain, session } from "electron";
import path from "node:path";
import { readFileSync, writeFileSync, mkdirSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { createControlWindow } from "../windows/controlWindow.js";
import { createDisplayWindows } from "../windows/displayWindow.js";
import {
  createMediaControlWindow,
  createPreviewWindow,
  createLiveWindow,
} from "../windows/mediaWindow.js";
import { PresenterStore } from "../state/presenterStore.js";
import { MediaStore, serializeLayers } from "../state/mediaStore.js";
import { MediaServer } from "../services/mediaServer.js";
import { pickMediaFile, pickTextFile } from "../services/mediaFiles.js";
import { resolveBibleId, getChapterVerses } from "../services/apiBible.js";
import { listCustomBibles, importBible, readLocalIndex, readLocalBook } from "../services/customBibles.js";

let controlWindow;
let displayWindows = [];
let mediaWindow;
let previewWindow;
let liveWindow;
let store;
let mediaStore;
let mediaServer;
let settingsPath;
let mediaSettingsPath;
let presetsPath;
const saveTimers = { settings: { current: null }, media: { current: null } };

// Live-reload watchers for text shots linked to a file (shot.textFile).
// Keyed by shot id — take() clones shots so the same id exists in both comps.
const textWatchers = new Map(); // shotId -> { path, mode, watcher, timer }

function collectLinkedShots() {
  const map = new Map();
  for (const compName of ["preview", "live"]) {
    for (const l of mediaStore?.state?.[compName]?.layers || []) {
      for (const s of l.shots || []) {
        if (s.textFile && !map.has(s.id)) {
          map.set(s.id, { path: s.textFile, mode: s.mode });
        }
      }
    }
  }
  return map;
}

async function reloadTextShot(shotId, w) {
  try {
    const content = await readFile(w.path, "utf8");
    const patch = w.mode === "lrc" ? { lrc: content } : { text: content };
    for (const comp of ["preview", "live"]) {
      for (const l of mediaStore.state[comp]?.layers || []) {
        if (l.shots?.some((s) => s.id === shotId)) {
          mediaStore.updateShot(comp, l.id, shotId, patch);
        }
      }
    }
  } catch {
    /* file unreadable — keep last good content */
  }
}

function syncTextWatchers() {
  if (!mediaStore) return;
  const wanted = collectLinkedShots();
  for (const [id, w] of textWatchers) {
    const next = wanted.get(id);
    if (!next || next.path !== w.path) {
      clearTimeout(w.timer);
      w.watcher.close();
      textWatchers.delete(id);
    } else {
      w.mode = next.mode; // mode may have been toggled after linking
    }
  }
  for (const [id, info] of wanted) {
    if (textWatchers.has(id)) continue;
    try {
      const watcher = watch(info.path, () => {
        const w = textWatchers.get(id);
        if (!w) return;
        clearTimeout(w.timer);
        w.timer = setTimeout(() => reloadTextShot(id, w), 300);
      });
      textWatchers.set(id, { ...info, watcher, timer: null });
    } catch {
      /* file missing — skip until it exists */
    }
  }
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function persist(filePath, timerRef, getPayload) {
  clearTimeout(timerRef.current);
  timerRef.current = setTimeout(() => {
    try {
      mkdirSync(path.dirname(filePath), { recursive: true });
      writeFileSync(filePath, JSON.stringify(getPayload()));
    } catch (err) {
      console.error("Failed to save settings:", err);
    }
  }, 400);
}

function broadcast(state) {
  for (const win of [controlWindow, ...displayWindows]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send("presenter:state", state);
    }
  }
}

function broadcastMedia(state) {
  // controlWindow is included so the bible control UI can show/switch the
  // program source (Verses | Lyrics) and read preview/live state.
  for (const win of [controlWindow, mediaWindow, previewWindow, liveWindow, ...displayWindows]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send("media:state", state);
    }
  }
}

function registerIpc() {
  store.onChange((state) => {
    broadcast(state);
    persist(settingsPath, saveTimers.settings, () => store.state.settings);
  });

  mediaStore.onChange((state) => {
    broadcastMedia(state);
    persist(mediaSettingsPath, saveTimers.media, () => ({
      preview: { layers: serializeLayers(state.preview.layers) },
      live: { layers: serializeLayers(state.live.layers) },
      programActive: state.programActive,
      transition: state.transition,
    }));
    syncTextWatchers();
  });
  syncTextWatchers();

  ipcMain.handle("presenter:getState", () => store.getState());
  ipcMain.on("presenter:showVerse", (_e, verse) => store.setSlide(verse));
  ipcMain.on("presenter:showText", (_e, slide) => store.setSlide(slide));
  ipcMain.on("presenter:clear", () => store.clear());
  ipcMain.on("presenter:setMode", (_e, mode) => store.setMode(mode));
  ipcMain.on("presenter:setSettings", (_e, patch) => store.setSettings(patch));
  ipcMain.on("presenter:setBrowse", (_e, ctx) => store.setBrowse(ctx));

  // Display-settings presets (named snapshots of store.state.settings)
  ipcMain.handle("presenter:listPresets", () => readJson(presetsPath) || []);
  ipcMain.handle("presenter:savePreset", (_e, { name, settings, media }) => {
    const list = readJson(presetsPath) || [];
    const entry = { name: String(name || "Preset"), settings, media, savedAt: Date.now() };
    const i = list.findIndex((p) => p.name === entry.name);
    if (i >= 0) list[i] = entry;
    else list.push(entry);
    try {
      writeFileSync(presetsPath, JSON.stringify(list));
    } catch (err) {
      console.error("Failed to save preset:", err);
    }
    return list;
  });
  ipcMain.handle("presenter:deletePreset", (_e, name) => {
    const list = (readJson(presetsPath) || []).filter((p) => p.name !== name);
    try {
      writeFileSync(presetsPath, JSON.stringify(list));
    } catch (err) {
      console.error("Failed to delete preset:", err);
    }
    return list;
  });
  ipcMain.on("presenter:next", () => store.emit()); // placeholder for lyrics queue
  ipcMain.on("presenter:prev", () => store.emit());

  ipcMain.handle("bible:getChapter", async (_e, { translationId, abbreviation, book, chapter }) => {
    const bibleId = await resolveBibleId(abbreviation);
    const verses = await getChapterVerses(bibleId, book, chapter);
    return { translationId, book, chapter, verses };
  });

  // User-imported local bible versions (stored in userData/bibles/)
  ipcMain.handle("bible:customVersions", () => listCustomBibles());
  ipcMain.handle("bible:import", (_e, payload) => importBible(payload));
  ipcMain.handle("bible:localIndex", (_e, { dir }) => readLocalIndex(dir));
  ipcMain.handle("bible:localChapter", (_e, { dir, book }) => readLocalBook(dir, book));

  // ---- Media / stage presenter ----
  ipcMain.handle("media:getState", () => mediaStore.getState());
  ipcMain.handle("media:addLayer", (_e, comp, type, init) =>
    mediaStore.addLayer(comp, type, init));
  ipcMain.handle("media:addEmptyLayer", (_e, comp, name) =>
    mediaStore.addEmptyLayer(comp, name));
  ipcMain.on("media:updateLayer", (_e, comp, id, patch) =>
    mediaStore.updateLayer(comp, id, patch));
  ipcMain.on("media:removeLayer", (_e, comp, id) => mediaStore.removeLayer(comp, id));
  ipcMain.handle("media:duplicateLayer", (_e, comp, id) => mediaStore.duplicateLayer(comp, id));
  ipcMain.on("media:moveLayer", (_e, comp, id, dir) => mediaStore.moveLayer(comp, id, dir));
  ipcMain.handle("media:addShot", (_e, comp, layerId, init) =>
    mediaStore.addShot(comp, layerId, init));
  ipcMain.handle("media:duplicateShot", (_e, comp, layerId, shotId) =>
    mediaStore.duplicateShot(comp, layerId, shotId));
  ipcMain.on("media:removeShot", (_e, comp, layerId, shotId) =>
    mediaStore.removeShot(comp, layerId, shotId));
  ipcMain.on("media:moveShot", (_e, comp, srcLayerId, shotId, dstLayerId, toIndex) =>
    mediaStore.moveShot(comp, srcLayerId, shotId, dstLayerId, toIndex));
  ipcMain.on("media:selectShot", (_e, comp, layerId, shotId) =>
    mediaStore.selectShot(comp, layerId, shotId));
  ipcMain.on("media:updateShot", (_e, comp, layerId, shotId, patch) =>
    mediaStore.updateShot(comp, layerId, shotId, patch));
  ipcMain.on("media:take", () => mediaStore.take());
  ipcMain.on("media:clearLive", () => mediaStore.clearLive());
  ipcMain.on("media:setProgramActive", (_e, active) => mediaStore.setProgramActive(active));
  ipcMain.handle("media:restoreCompositions", (_e, payload) =>
    mediaStore.restoreCompositions(payload));
  ipcMain.on("media:setTransition", (_e, patch) => mediaStore.setTransition(patch));
  // High-frequency clock reports from the control window's media engine
  ipcMain.on("media:timeBatch", (_e, updates) => mediaStore.applyTimeUpdates(updates));

  // App-level window controls for the menu bar
  ipcMain.on("app:quit", () => app.quit());
  ipcMain.on("app:reload", (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    w?.webContents.reload();
  });
  ipcMain.on("app:minimize", (e) => {
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  ipcMain.on("app:toggleFullscreen", (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) w.setFullScreen(!w.isFullScreen());
  });
  ipcMain.handle("app:toggleAlwaysOnTop", (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return false;
    const next = !w.isAlwaysOnTop();
    w.setAlwaysOnTop(next);
    return next;
  });
  ipcMain.handle("app:getVersion", () => app.getVersion());

  ipcMain.handle("media:pickFile", (e, kind) =>
    pickMediaFile(kind, BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle("media:pickText", (e) =>
    pickTextFile(BrowserWindow.fromWebContents(e.sender)));

  ipcMain.on("media:openPreview", () => {
    if (previewWindow && !previewWindow.isDestroyed()) {
      previewWindow.focus();
      return;
    }
    createPreviewWindow().then((win) => {
      previewWindow = win;
      mediaStore.setWindowFlag("preview", true);
      win.on("closed", () => {
        previewWindow = null;
        mediaStore.setWindowFlag("preview", false);
      });
    });
  });
  ipcMain.on("media:closePreview", () => {
    if (previewWindow && !previewWindow.isDestroyed()) previewWindow.close();
    else mediaStore.setWindowFlag("preview", false);
  });
  ipcMain.on("media:openLive", () => {
    if (liveWindow && !liveWindow.isDestroyed()) {
      liveWindow.focus();
      return;
    }
    createLiveWindow().then((win) => {
      liveWindow = win;
      mediaStore.setWindowFlag("live", true);
      win.on("closed", () => {
        liveWindow = null;
        mediaStore.setWindowFlag("live", false);
      });
    });
  });
  ipcMain.on("media:closeLive", () => {
    if (liveWindow && !liveWindow.isDestroyed()) liveWindow.close();
    else mediaStore.setWindowFlag("live", false);
  });
  ipcMain.on("media:focus", () => {
    if (mediaWindow && !mediaWindow.isDestroyed()) mediaWindow.focus();
    else createMediaControlWindow().then((win) => { mediaWindow = win; });
  });
  ipcMain.on("media:fullscreenLive", () => {
    if (liveWindow && !liveWindow.isDestroyed()) {
      liveWindow.setFullScreen(!liveWindow.isFullScreen());
    }
  });
}

app.whenReady().then(async () => {
  // Allow camera/mic capture for camera & microphone layers
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(true);
  });
  session.defaultSession.setPermissionCheckHandler(() => true);

  mediaServer = new MediaServer();
  await mediaServer.start();

  settingsPath = path.join(app.getPath("userData"), "display-settings.json");
  mediaSettingsPath = path.join(app.getPath("userData"), "media-settings.json");
  presetsPath = path.join(app.getPath("userData"), "display-presets.json");
  store = new PresenterStore(readJson(settingsPath));
  mediaStore = new MediaStore(readJson(mediaSettingsPath));
  mediaStore.setMediaBase(mediaServer.base);
  registerIpc();
  controlWindow = await createControlWindow();
  displayWindows = await createDisplayWindows();
  // The lyrics/media editor now lives inside the control window; the
  // standalone media window is created lazily via media:focus if needed.

  app.on("activate", async () => {
    if (controlWindow === null) {
      controlWindow = await createControlWindow();
    }
    if (displayWindows.length === 0) {
      displayWindows = await createDisplayWindows();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    mediaServer?.stop();
    app.quit();
  }
});
