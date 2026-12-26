import { app, BrowserWindow, ipcMain, screen, session, shell } from "electron";
import path from "node:path";
import { readFileSync, writeFileSync, mkdirSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { createControlWindow } from "../windows/controlWindow.js";
import { createDisplayWindow } from "../windows/displayWindow.js";
import {
  createMediaControlWindow,
  createPreviewWindow,
  createLiveWindow,
} from "../windows/mediaWindow.js";
import { openSongSearch, closeSongSearch, isSearchWebContents } from "../windows/searchWindow.js";
import { isAppRendererUrl } from "../config/renderer.js";
import { PresenterStore } from "../state/presenterStore.js";
import { MediaStore, serializeLayers, MEDIA_COMPS } from "../state/mediaStore.js";
import { MediaServer } from "../services/mediaServer.js";
import { pickMediaFile, pickTextFile } from "../services/mediaFiles.js";
import { pptSlideCount } from "../services/pptSlides.js";
import { resolveBibleId, getChapterVerses } from "../services/apiBible.js";
import { listCustomBibles, importBible, readLocalIndex, readLocalBook } from "../services/customBibles.js";
import { listSongs, saveSong, deleteSong } from "../services/songs.js";
import { StreamService } from "../services/streamService.js";
import { RecordingService } from "../services/recordingService.js";
import {
  saveStreamKey,
  removeStreamKey,
  clearStreamCredentials,
} from "../services/streamCredentials.js";
import {
  createLocalLiveCaptureWindow,
  createStreamCaptureWindow,
  createStreamLiveWindow,
  captureFrame,
  captureFrameMeta,
} from "../windows/captureWindow.js";

// Packaged builds get a clean app name — package.json's "name" is a
// dev-artifact ("faithpresenter.json") and would leak into userData paths
// like %APPDATA%/faithpresenter.json on Windows. Dev keeps the old dir so
// existing settings are preserved.
if (app.isPackaged) app.setName("FaithPresenter");

let controlWindow;
let displayWindows = [];
const displayWindowMap = new Map(); // display.id -> BrowserWindow
let displaySyncTimer = null;
let displaySyncChain = Promise.resolve();
let mediaWindow;
let previewWindow;
let liveWindow;
let streamCaptureWindow;
let localLiveCaptureWindow;
let streamLiveWindow;
let streamService;
let recordingService;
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
  for (const compName of MEDIA_COMPS) {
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
    for (const comp of MEDIA_COMPS) {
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

// Only two screens ever show the program — the primary display plus the
// first additional one, regardless of how many monitors are connected.
const MAX_DISPLAY_WINDOWS = 2;

/**
 * Reconcile display windows with the currently connected displays:
 * create windows for new displays, close windows on removed displays, and
 * re-fit windows whose display geometry changed (mirror <-> extend, etc.).
 */
async function syncDisplayWindows() {
  const primary = screen.getPrimaryDisplay();
  const displays = screen
    .getAllDisplays()
    .slice()
    .sort((a, b) => Number(b.id === primary.id) - Number(a.id === primary.id))
    .slice(0, MAX_DISPLAY_WINDOWS);
  const liveIds = new Set(displays.map((d) => d.id));

  for (const [id, win] of displayWindowMap) {
    if (!liveIds.has(id)) {
      if (!win.isDestroyed()) win.destroy();
      displayWindowMap.delete(id);
    }
  }

  for (const display of displays) {
    const bounds = display.bounds;
    const existing = displayWindowMap.get(display.id);
    if (existing && !existing.isDestroyed()) {
      const b = existing.getBounds();
      if (
        b.x !== bounds.x || b.y !== bounds.y ||
        b.width !== bounds.width || b.height !== bounds.height
      ) {
        existing.setBounds(bounds);
      }
      if (!existing.isFullScreen()) existing.setFullScreen(true);
      continue;
    }
    const win = await createDisplayWindow(display);
    displayWindowMap.set(display.id, win);
    win.on("closed", () => {
      displayWindowMap.delete(display.id);
      displayWindows = displayWindows.filter((w) => w !== win);
    });
    displayWindows.push(win);
  }
  displayWindows = displayWindows.filter((w) => !w.isDestroyed());
}

function scheduleDisplaySync() {
  clearTimeout(displaySyncTimer);
  displaySyncTimer = setTimeout(() => {
    displaySyncChain = displaySyncChain
      .then(() => syncDisplayWindows())
      .catch((err) => console.error("Display sync failed:", err));
  }, 250);
}

function broadcast(state) {
  for (const win of [controlWindow, localLiveCaptureWindow, streamCaptureWindow, streamLiveWindow, ...displayWindows]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send("presenter:state", state);
    }
  }
}

function broadcastMedia(state) {
  // controlWindow is included so the bible control UI can show/switch the
  // program source (Verses | Lyrics) and read preview/live-output state.
  for (const win of [controlWindow, mediaWindow, previewWindow, liveWindow, localLiveCaptureWindow, streamCaptureWindow, streamLiveWindow, ...displayWindows]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send("media:state", state);
    }
  }
}

function broadcastStream(status) {
  for (const win of [controlWindow, mediaWindow, previewWindow, liveWindow, localLiveCaptureWindow, streamCaptureWindow, streamLiveWindow, ...displayWindows]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send("stream:status", status);
    }
  }
}

/**
 * WebContents used as the stream video source. Streaming always uses the
 * dedicated hidden stream-program window so streamLive stays independent
 * from whatever the local displays are showing.
 */
function streamWebContents() {
  // The toggleable Stream Live monitor is preferred when open — it renders
  // the same streamLive program, and capturePage() works on visible windows.
  if (streamLiveWindow && !streamLiveWindow.isDestroyed()) {
    return streamLiveWindow.webContents;
  }
  if (streamCaptureWindow && !streamCaptureWindow.isDestroyed()) {
    return streamCaptureWindow.webContents;
  }
  return null;
}

async function ensureStreamCaptureTarget(cfg) {
  // The visible Stream Live window IS a valid capture target — never create
  // a second hidden streamLive renderer while it is open. It renders at its
  // own size; the frame pump resizes to the stream resolution.
  if (streamLiveWindow && !streamLiveWindow.isDestroyed()) return;
  if (streamCaptureWindow && !streamCaptureWindow.isDestroyed()) {
    // Match the hidden window to the requested output resolution so frames
    // are captured natively instead of upscaled from 720p. Only done at
    // (re)start — resizing mid-stream would drop paints.
    if (cfg && Number.isFinite(cfg.width) && Number.isFinite(cfg.height)) {
      try {
        const [w, h] = streamCaptureWindow.getContentSize();
        if (w !== cfg.width || h !== cfg.height) {
          streamCaptureWindow.setContentSize(cfg.width, cfg.height);
        }
      } catch { /* window mid-teardown — next start recreates it */ }
    }
    return;
  }
  streamCaptureWindow = await createStreamCaptureWindow(
    cfg && Number.isFinite(cfg.width) && Number.isFinite(cfg.height)
      ? { width: cfg.width, height: cfg.height }
      : {}
  );
  streamCaptureWindow.on("closed", () => {
    streamCaptureWindow = null;
  });
}

function broadcastRecording(status) {
  for (const win of [controlWindow, mediaWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send("recording:status", status);
  }
}

function resolvedDisplayComp() {
  const state = mediaStore.state;
  let comp =
    state.displayProgram === "streamLive"
      ? "streamLive"
      : state.displayProgram === "selected"
        ? (state.liveTarget === "streamLive" ? "streamLive" : "localLive")
        : "localLive";
  if (state.outputs?.[comp] === false) {
    const other = comp === "localLive" ? "streamLive" : "localLive";
    if (state.outputs?.[other] !== false) comp = other;
  }
  return comp;
}

function activeProgramAudio(comp) {
  if (!mediaStore.state.programs?.[comp]) return false;
  return (mediaStore.state[comp]?.layers || []).some((layer) => {
    if (layer.visible === false || layer.previewOff) return false;
    const shot = layer.shots?.find((item) => item.id === layer.activeShot) || layer.shots?.[0];
    if (!shot || shot.muted || shot.volume === 0 || layer.muted || layer.volume === 0) return false;
    const type = shot.type || layer.type;
    if (type === "audio" || type === "video") {
      return !!shot.media?.path && !!shot.playback?.playing;
    }
    return type === "mic" || type === "camAudio";
  });
}

function findDisplayId(value) {
  return [...displayWindowMap.keys()].find((id) => String(id) === String(value));
}

async function ensureLocalLiveCaptureTarget() {
  if (liveWindow && !liveWindow.isDestroyed()) return;
  if (localLiveCaptureWindow && !localLiveCaptureWindow.isDestroyed()) return;
  localLiveCaptureWindow = await createLocalLiveCaptureWindow();
  localLiveCaptureWindow.on("closed", () => {
    localLiveCaptureWindow = null;
  });
}

function recordingCapture() {
  return {
    displays: () => screen.getAllDisplays()
      .filter((display) => {
        const win = displayWindowMap.get(display.id);
        return win && !win.isDestroyed();
      })
      .map((display) => ({
        id: String(display.id),
        label: display.id === screen.getPrimaryDisplay().id ? "Primary display" : `Display ${display.id}`,
        width: display.bounds.width,
        height: display.bounds.height,
      })),
    validate: (settings) => {
      let comp;
      if (settings.source === "display") {
        if (findDisplayId(settings.displayId) === undefined) return null;
        comp = resolvedDisplayComp();
      } else {
        comp = settings.source;
      }
      const audioAvailable = activeProgramAudio(comp);
      return { comp, audioAvailable };
    },
    ensure: async (settings) => {
      if (settings.mode !== "audioVideo") return;
      if (settings.source === "display") {
        if (findDisplayId(settings.displayId) === undefined) {
          throw new Error("The selected physical display is no longer available");
        }
      } else if (settings.source === "localLive") {
        await ensureLocalLiveCaptureTarget();
      } else if (settings.source === "streamLive") {
        await ensureStreamCaptureTarget();
      }
    },
    get: (settings) => {
      let win;
      if (settings.source === "display") win = displayWindowMap.get(findDisplayId(settings.displayId));
      else if (settings.source === "localLive") win = liveWindow || localLiveCaptureWindow;
      else if (settings.source === "streamLive") win = streamLiveWindow || streamCaptureWindow;
      return win && !win.isDestroyed() ? win.webContents : null;
    },
    release: (settings) => {
      if (settings?.source === "localLive" && localLiveCaptureWindow && !localLiveCaptureWindow.isDestroyed()) {
        localLiveCaptureWindow.close();
      }
    },
    frame: captureFrame,
  };
}

// ---------- IPC sender / payload validation ----------
//
// Every privileged channel below is wrapped by appHandle/appOn, which first
// verifies the message came from the TOP frame of one of this app's own
// renderer windows (our Vite dev server in dev, dist/index.html in prod).
// The song-search window loads arbitrary https sites — it fails this check
// and can only reach the dedicated search:importLyrics channel, which is
// guarded separately against that window's webContents.

function isTrustedAppSender(e) {
  const wc = e?.sender;
  if (!wc || wc.isDestroyed()) return false;
  const frame = e.senderFrame;
  // Only the main frame may drive IPC — a subframe (iframe) inside our
  // renderer must not inherit the bridge.
  if (!frame || frame !== wc.mainFrame) return false;
  return isAppRendererUrl(wc.getURL() || frame.url || "");
}

function assertAppSender(e) {
  if (!isTrustedAppSender(e)) {
    throw new Error("IPC call rejected: untrusted sender");
  }
}

const appHandle = (channel, fn) =>
  ipcMain.handle(channel, (e, ...args) => {
    assertAppSender(e);
    return fn(e, ...args);
  });

const appOn = (channel, fn) =>
  ipcMain.on(channel, (e, ...args) => {
    if (!isTrustedAppSender(e)) return;
    try {
      fn(e, ...args);
    } catch (err) {
      // A rejected payload must never crash the main process.
      console.error(`IPC handler "${channel}" rejected input:`, err?.message || err);
    }
  });

const isPlainObject = (v) =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Reject oversized/invalid JSON payloads before they reach the stores. */
function jsonSize(v) {
  try {
    return JSON.stringify(v)?.length ?? Infinity;
  } catch {
    return Infinity;
  }
}

function assertPayload(v, maxBytes = 1024 * 1024, what = "payload") {
  if (!isPlainObject(v) && !Array.isArray(v)) {
    throw new Error(`Invalid ${what}: expected an object`);
  }
  if (jsonSize(v) > maxBytes) {
    throw new Error(`Invalid ${what}: too large`);
  }
}

function assertOptionalPayload(v, maxBytes, what) {
  if (v == null) return;
  assertPayload(v, maxBytes, what);
}

/** http(s) URL with sane length — the only schemes openExternal accepts. */
function isHttpUrl(url) {
  if (typeof url !== "string" || url.length > 2048) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

const MEDIA_COMP_NAMES = new Set(MEDIA_COMPS);
function assertComp(comp) {
  if (!MEDIA_COMP_NAMES.has(comp)) throw new Error("Unknown media composition");
}

function registerIpc() {
  store.onChange((state) => {
    broadcast(state);
    persist(settingsPath, saveTimers.settings, () => store.state.settings);
  });

  mediaStore.onChange((state) => {
    broadcastMedia(state);
    recordingService?.refreshAudio();
    persist(mediaSettingsPath, saveTimers.media, () => ({
      preview: { layers: serializeLayers(state.preview.layers) },
      streamPreview: { layers: serializeLayers(state.streamPreview.layers) },
      localLive: { layers: serializeLayers(state.localLive.layers) },
      streamLive: { layers: serializeLayers(state.streamLive.layers) },
      programs: state.programs,
      displayProgram: state.displayProgram,
      liveTarget: state.liveTarget,
      transition: state.transition,
    }));
    syncTextWatchers();
  });
  syncTextWatchers();

  appHandle("presenter:getState", () => store.getState());
  appOn("presenter:showVerse", (_e, verse) => {
    assertPayload(verse, 512 * 1024, "verse");
    store.setSlide(verse);
  });
  appOn("presenter:showText", (_e, slide) => {
    assertPayload(slide, 512 * 1024, "slide");
    store.setSlide(slide);
  });
  appOn("presenter:clear", () => store.clear());
  appOn("presenter:setMode", (_e, mode) => {
    if (typeof mode !== "string" || mode.length > 32) return;
    store.setMode(mode);
  });
  appOn("presenter:setSettings", (_e, patch) => {
    assertOptionalPayload(patch, 256 * 1024, "settings patch");
    store.setSettings(patch);
  });
  appOn("presenter:setBrowse", (_e, ctx) => {
    assertOptionalPayload(ctx, 64 * 1024, "browse context");
    store.setBrowse(ctx);
  });

  // Display-settings presets (named snapshots of store.state.settings)
  appHandle("presenter:listPresets", () => readJson(presetsPath) || []);
  appHandle("presenter:savePreset", (_e, { name, settings, media } = {}) => {
    if (jsonSize({ name, settings, media }) > 8 * 1024 * 1024) {
      throw new Error("Preset is too large");
    }
    mediaServer?.registerPathsIn(media);
    const list = readJson(presetsPath) || [];
    const entry = { name: String(name || "Preset").slice(0, 200), settings, media, savedAt: Date.now() };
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
  appHandle("presenter:deletePreset", (_e, name) => {
    const list = (readJson(presetsPath) || []).filter((p) => p.name !== name);
    try {
      writeFileSync(presetsPath, JSON.stringify(list));
    } catch (err) {
      console.error("Failed to delete preset:", err);
    }
    return list;
  });
  appOn("presenter:next", () => store.emit()); // placeholder for lyrics queue
  appOn("presenter:prev", () => store.emit());

  appHandle("bible:getChapter", async (_e, { translationId, abbreviation, book, chapter } = {}) => {
    if (
      typeof abbreviation !== "string" || abbreviation.length > 32 ||
      typeof book !== "string" || !/^[A-Za-z0-9]{1,10}$/.test(book) ||
      !Number.isInteger(chapter) || chapter < 1 || chapter > 200
    ) {
      throw new Error("Invalid chapter request");
    }
    const bookId = book.toUpperCase();
    const bibleId = await resolveBibleId(abbreviation);
    const verses = await getChapterVerses(bibleId, bookId, chapter);
    return { translationId: String(translationId || "").slice(0, 64), book: bookId, chapter, verses };
  });

  // User-imported local bible versions (stored in userData/bibles/)
  appHandle("bible:customVersions", () => listCustomBibles());
  appHandle("bible:import", (_e, payload) => {
    assertPayload(payload, 25 * 1024 * 1024, "bible import");
    return importBible(payload);
  });
  appHandle("bible:localIndex", (_e, { dir }) => readLocalIndex(dir));
  appHandle("bible:localChapter", (_e, { dir, book }) => readLocalBook(dir, book));

  // User song library (songs.json in userData)
  appHandle("songs:list", () => listSongs());
  appHandle("songs:save", (_e, song) => {
    assertPayload(song, 1024 * 1024, "song");
    return saveSong(song);
  });
  appHandle("songs:delete", (_e, id) => deleteSong(id));

  // ---- Media / stage presenter ----
  appHandle("media:getState", () => mediaStore.getState());
  appHandle("media:addLayer", (_e, comp, type, init) => {
    assertComp(comp);
    mediaServer?.registerPathsIn(init);
    return mediaStore.addLayer(comp, type, init);
  });
  appHandle("media:addEmptyLayer", (_e, comp, name, index) => {
    assertComp(comp);
    return mediaStore.addEmptyLayer(comp, name, index);
  });
  appOn("media:updateLayer", (_e, comp, id, patch) => {
    if (!MEDIA_COMP_NAMES.has(comp)) return;
    mediaServer?.registerPathsIn(patch);
    mediaStore.updateLayer(comp, id, patch);
  });
  appOn("media:removeLayer", (_e, comp, id) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.removeLayer(comp, id);
  });
  appHandle("media:duplicateLayer", (_e, comp, id) => {
    assertComp(comp);
    return mediaStore.duplicateLayer(comp, id);
  });
  appOn("media:moveLayer", (_e, comp, id, dir) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.moveLayer(comp, id, dir);
  });
  appHandle("media:addShot", (_e, comp, layerId, init) => {
    assertComp(comp);
    mediaServer?.registerPathsIn(init);
    return mediaStore.addShot(comp, layerId, init);
  });
  appHandle("media:duplicateShot", (_e, comp, layerId, shotId) => {
    assertComp(comp);
    return mediaStore.duplicateShot(comp, layerId, shotId);
  });
  appOn("media:removeShot", (_e, comp, layerId, shotId) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.removeShot(comp, layerId, shotId);
  });
  appOn("media:moveShot", (_e, comp, srcLayerId, shotId, dstLayerId, toIndex) => {
    if (MEDIA_COMP_NAMES.has(comp)) {
      mediaStore.moveShot(comp, srcLayerId, shotId, dstLayerId, toIndex);
    }
  });
  appOn("media:selectShot", (_e, comp, layerId, shotId) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.selectShot(comp, layerId, shotId);
  });
  appOn("media:updateShot", (_e, comp, layerId, shotId, patch) => {
    if (!MEDIA_COMP_NAMES.has(comp)) return;
    mediaServer?.registerPathsIn(patch);
    mediaStore.updateShot(comp, layerId, shotId, patch);
  });
  appOn("media:take", (_e, comp) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.take(comp);
  });
  appOn("media:clearLive", (_e, comp) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.clearLive(comp);
  });
  appOn("media:setProgramActive", (_e, program, active) => {
    // Legacy boolean form targets localLive (kept for contract compat).
    if (typeof program === "boolean" || program === "localLive" || program === "streamLive") {
      mediaStore.setProgramActive(program, active);
    }
  });
  appOn("media:setDisplayProgram", (_e, program) => {
    if (program === "localLive" || program === "streamLive" || program === "selected") {
      mediaStore.setDisplayProgram(program);
    }
  });
  appOn("media:setLiveTarget", (_e, comp) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.setLiveTarget(comp);
  });
  appOn("media:setOutputEnabled", (_e, comp, enabled) => {
    if (MEDIA_COMP_NAMES.has(comp)) mediaStore.setOutputEnabled(comp, enabled);
  });
  appOn("media:setStreamSource", (_e, source) => {
    if (source === "own" || source === "local") mediaStore.setStreamSource(source);
  });
  appHandle("media:restoreCompositions", (_e, payload) => {
    assertPayload(payload, 8 * 1024 * 1024, "compositions");
    mediaServer?.registerPathsIn(payload);
    return mediaStore.restoreCompositions(payload);
  });
  appOn("media:setTransition", (_e, patch) => {
    assertOptionalPayload(patch, 64 * 1024, "transition");
    mediaStore.setTransition(patch);
  });
  // High-frequency clock reports from the control window's media engine
  appOn("media:timeBatch", (_e, updates) => {
    if (Array.isArray(updates) && updates.length <= 20000) {
      mediaStore.applyTimeUpdates(updates);
    }
  });
  // Beat/tempo reports from the control window's beat detectors — rebroadcast
  // to every window (including the sender, whose preview/live monitors also
  // render beat-synced shots).
  appOn("media:beats", (_e, payload) => {
    if (jsonSize(payload) > 256 * 1024) return;
    for (const win of [controlWindow, mediaWindow, previewWindow, liveWindow, localLiveCaptureWindow, streamCaptureWindow, streamLiveWindow, ...displayWindows]) {
      if (win && !win.isDestroyed()) {
        win.webContents.send("media:beats", payload);
      }
    }
  });

  // App-level window controls for the menu bar
  appOn("app:quit", () => app.quit());
  appOn("app:reload", (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    w?.webContents.reload();
  });
  appOn("app:minimize", (e) => {
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  appOn("app:toggleFullscreen", (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) w.setFullScreen(!w.isFullScreen());
  });
  appHandle("app:toggleAlwaysOnTop", (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return false;
    const next = !w.isAlwaysOnTop();
    w.setAlwaysOnTop(next);
    return next;
  });
  appHandle("app:isAlwaysOnTop", (e) =>
    BrowserWindow.fromWebContents(e.sender)?.isAlwaysOnTop() ?? false
  );
  appHandle("app:getVersion", () => app.getVersion());
  appHandle("app:openExternal", (_e, url) => {
    // http(s) only — file:, javascript:, data: and every other scheme is
    // rejected before it can reach the OS handler.
    if (isHttpUrl(url)) {
      shell.openExternal(url).catch(() => {});
    }
  });
  appHandle("app:openSongSearch", (_e, url) => {
    if (isHttpUrl(url)) openSongSearch(url);
  });
  // Lyrics text sent from the in-app search popup's "Send lyrics" button —
  // forwarded to the control window, which prefills the new-song form.
  // This is the ONLY channel the external search window may reach: the
  // sender must be that window's own webContents (external pages fail the
  // app-renderer check, and every other channel drops them silently).
  ipcMain.on("search:importLyrics", (e, text) => {
    if (!isSearchWebContents(e.sender)) return;
    if (typeof text !== "string") return;
    if (text.trim() && controlWindow && !controlWindow.isDestroyed()) {
      controlWindow.webContents.send("songs:importLyrics", text.slice(0, 50000));
    }
    // Done with the popup — close it to free the renderer process.
    closeSongSearch();
  });

  appHandle("media:pickFile", async (e, kind) => {
    const file = await pickMediaFile(kind, BrowserWindow.fromWebContents(e.sender));
    if (file?.path) mediaServer?.registerPath(file.path);
    return file;
  });
  appHandle("media:pickText", async (e) => {
    const file = await pickTextFile(BrowserWindow.fromWebContents(e.sender));
    if (file?.path) mediaServer?.registerPath(file.path);
    return file;
  });
  appHandle("media:pptSlides", (_e, filePath) => {
    // Slide counting reads the whole file — restrict it to files that were
    // actually picked/approved for media serving.
    if (!mediaServer?.isAllowed(filePath)) return 0;
    return pptSlideCount(filePath);
  });

  // ---- YouTube Live streaming ----
  // Status is safe for every window (no secrets). Control operations are
  // restricted to the control/media editor windows — display and stage
  // slaves can observe status but cannot start/stop streams or touch keys.
  const streamSenderOk = (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    return w === controlWindow || w === mediaWindow;
  };
  const guardStream = (e) => {
    if (!streamSenderOk(e)) throw new Error("Streaming controls are only available from the editor window");
  };
  appHandle("stream:getStatus", () => streamService.getStatus());
  appHandle("stream:saveKey", (e, payload) => {
    guardStream(e);
    assertPayload(payload ?? {}, 16 * 1024, "stream credentials");
    return saveStreamKey(payload?.key, payload?.url);
  });
  appHandle("stream:removeKey", (e) => {
    guardStream(e);
    return removeStreamKey();
  });
  appHandle("stream:saveSettings", (e, patch) => {
    guardStream(e);
    assertOptionalPayload(patch, 64 * 1024, "stream settings");
    return streamService.saveSettings(patch);
  });
  appHandle("stream:start", (e, settings) => {
    guardStream(e);
    assertOptionalPayload(settings, 64 * 1024, "stream settings");
    return streamService.start(settings);
  });
  appHandle("stream:stop", (e) => {
    guardStream(e);
    return streamService.stop();
  });
  // Program master audio: interleaved Float32 PCM chunks from the control
  // window's audio-bus tap, forwarded to ffmpeg's audio stdin pipe. Same
  // sender guard as other stream controls; the service drops chunks when
  // ffmpeg falls behind (bounded latency over unbounded queueing).
  appOn("stream:audio", (e, pcm) => {
    if (!streamSenderOk(e)) return;
    streamService.writeAudio(pcm);
  });

  // Recording uses its own FFmpeg process and private PCM channel. It never
  // shares RTMPS state or stream:audio and is controlled only by editor windows.
  const recordingSenderOk = (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return win === controlWindow || win === mediaWindow;
  };
  const guardRecording = (e) => {
    if (!recordingSenderOk(e)) throw new Error("Recording controls are only available from the editor window");
  };
  appHandle("recording:getSources", (e) => {
    guardRecording(e);
    return recordingService.getSources();
  });
  appHandle("recording:chooseFolder", (e) => {
    guardRecording(e);
    return recordingService.chooseFolder(BrowserWindow.fromWebContents(e.sender));
  });
  appHandle("recording:start", (e, settings) => {
    guardRecording(e);
    assertOptionalPayload(settings, 64 * 1024, "recording settings");
    return recordingService.start(settings);
  });
  appHandle("recording:pause", (e) => {
    guardRecording(e);
    return recordingService.pause();
  });
  appHandle("recording:resume", (e) => {
    guardRecording(e);
    return recordingService.resume();
  });
  appHandle("recording:stop", (e) => {
    guardRecording(e);
    return recordingService.stop();
  });
  appHandle("recording:openFolder", (e, filePath) => {
    guardRecording(e);
    const target = typeof filePath === "string"
      ? recordingService.getStatus().history.find((entry) => entry.filePath === filePath)?.filePath
      : recordingService.getStatus().folder;
    if (target) shell.showItemInFolder(target);
    else return shell.openPath(recordingService.getStatus().folder);
    return true;
  });
  appOn("recording:audio", (e, pcm) => {
    if (recordingSenderOk(e)) recordingService.writeAudio(pcm);
  });

  appOn("media:openPreview", () => {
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
    }).catch((err) => console.error("Preview window failed:", err?.message || err));
  });
  appOn("media:closePreview", () => {
    if (previewWindow && !previewWindow.isDestroyed()) previewWindow.close();
    else mediaStore.setWindowFlag("preview", false);
  });
  appOn("media:openLive", () => {
    if (liveWindow && !liveWindow.isDestroyed()) {
      liveWindow.focus();
      return;
    }
    createLiveWindow().then((win) => {
      liveWindow = win;
      mediaStore.setWindowFlag("localLive", true);
      win.on("closed", () => {
        liveWindow = null;
        mediaStore.setWindowFlag("localLive", false);
        const recording = recordingService?.getStatus?.();
        if (recording?.source === "localLive" && recording.mode === "audioVideo" &&
            ["recording", "paused", "stopping"].includes(recording.state)) {
          ensureLocalLiveCaptureTarget().catch((err) => console.error("Local Live recording target failed:", err));
        }
      });
    }).catch((err) => console.error("Live window failed:", err?.message || err));
  });
  appOn("media:closeLive", () => {
    if (liveWindow && !liveWindow.isDestroyed()) liveWindow.close();
    else mediaStore.setWindowFlag("localLive", false);
  });
  appOn("media:openStreamLive", () => {
    if (streamLiveWindow && !streamLiveWindow.isDestroyed()) {
      streamLiveWindow.focus();
      return;
    }
    createStreamLiveWindow().then((win) => {
      streamLiveWindow = win;
      mediaStore.setWindowFlag("streamLive", true);
      // The visible monitor replaces the hidden capture target — never keep
      // two streamLive renderers alive at once.
      if (streamCaptureWindow && !streamCaptureWindow.isDestroyed()) {
        streamCaptureWindow.close();
      }
      win.on("closed", () => {
        streamLiveWindow = null;
        mediaStore.setWindowFlag("streamLive", false);
        // If a program-source stream is running, fall back to the hidden
        // capture window so the frame pump keeps working with the monitor
        // closed.
        const st = streamService?.getStatus?.();
        const recording = recordingService?.getStatus?.();
        if (
          (st &&
            st.settings?.source === "program" &&
            ["connecting", "live", "reconnecting", "stopping"].includes(st.state)) ||
          (recording?.source === "streamLive" && recording.mode === "audioVideo" &&
            ["recording", "paused", "stopping"].includes(recording.state))
        ) {
          ensureStreamCaptureTarget().catch(() => {});
        }
      });
    }).catch((err) => console.error("Stream Live window failed:", err?.message || err));
  });
  appOn("media:closeStreamLive", () => {
    if (streamLiveWindow && !streamLiveWindow.isDestroyed()) streamLiveWindow.close();
    else mediaStore.setWindowFlag("streamLive", false);
  });
  appOn("media:focus", () => {
    if (mediaWindow && !mediaWindow.isDestroyed()) mediaWindow.focus();
    else createMediaControlWindow().then((win) => { mediaWindow = win; })
      .catch((err) => console.error("Media window failed:", err?.message || err));
  });
  appOn("media:fullscreenLive", () => {
    if (liveWindow && !liveWindow.isDestroyed()) {
      liveWindow.setFullScreen(!liveWindow.isFullScreen());
    }
  });
}

app.whenReady().then(async () => {
  // Packaged builds must be detectable by config/renderer.js and
  // mediaServer.js — they key dev-vs-prod behavior off APP_PACKAGED.
  if (app.isPackaged) process.env.APP_PACKAGED = "1";

  // Explicit permission policy — deny everything except camera/mic capture,
  // which the media layers (camera shots, mic/audio shots, device pickers)
  // genuinely need via getUserMedia. Only our own app-renderer windows may
  // be granted anything; the song-search window and any other webContents
  // are refused outright.
  const isAppWebContents = (wc) => {
    if (!wc || wc.isDestroyed()) return false;
    return isAppRendererUrl(wc.getURL());
  };
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (!isAppWebContents(wc)) {
      callback(false);
      return;
    }
    if (permission !== "media") {
      callback(false);
      return;
    }
    // "media" covers camera (video) and microphone (audio); refuse any
    // other media kinds (e.g. protected content) just in case.
    const types = details?.mediaTypes || [];
    const allowed = types.length === 0 || types.every((t) => t === "audio" || t === "video");
    callback(allowed);
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => {
    if (!isAppWebContents(wc) || permission !== "media") return false;
    const types = details?.mediaTypes || [];
    return types.length === 0 || types.every((t) => t === "audio" || t === "video");
  });

  mediaServer = new MediaServer();
  await mediaServer.start();

  settingsPath = path.join(app.getPath("userData"), "display-settings.json");
  mediaSettingsPath = path.join(app.getPath("userData"), "media-settings.json");
  presetsPath = path.join(app.getPath("userData"), "display-presets.json");
  store = new PresenterStore(readJson(settingsPath));
  mediaStore = new MediaStore(readJson(mediaSettingsPath));
  mediaStore.setMediaBase(mediaServer.base, mediaServer.token);
  // Stream keys/URLs are session-only — wipe any stored credentials so a
  // key can never silently persist across launches.
  clearStreamCredentials();
  streamService = new StreamService({
    onStatus: broadcastStream,
    capture: {
      ensure: ensureStreamCaptureTarget,
      get: streamWebContents,
      frame: captureFrame,
      frameMeta: captureFrameMeta,
    },
  });
  recordingService = new RecordingService({
    onStatus: broadcastRecording,
    capture: recordingCapture(),
  });
  registerIpc();
  controlWindow = await createControlWindow();
  await syncDisplayWindows();
  // Reconcile display windows when monitors are hot-plugged or the OS
  // switches mirror <-> extend (display ids/bounds change).
  screen.on("display-added", scheduleDisplaySync);
  screen.on("display-removed", scheduleDisplaySync);
  screen.on("display-metrics-changed", scheduleDisplaySync);
  // The lyrics/media editor now lives inside the control window; the
  // standalone media window is created lazily via media:focus if needed.

  app.on("activate", async () => {
    if (controlWindow === null) {
      controlWindow = await createControlWindow();
    }
    if (displayWindowMap.size === 0) {
      await syncDisplayWindows();
    }
  });
});

// Kill the FFmpeg child (and stop the frame pump) before the process exits
// so no orphaned encoder is left holding the RTMPS connection.
let streamQuitHandled = false;
app.on("before-quit", (e) => {
  if (streamQuitHandled) return;
  streamQuitHandled = true;
  e.preventDefault();
  Promise.allSettled([streamService?.shutdown(), recordingService?.shutdown()])
    .catch(() => {})
    .finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    mediaServer?.stop();
    app.quit();
  }
});
