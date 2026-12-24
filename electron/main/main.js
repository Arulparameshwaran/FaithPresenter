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
import { openSongSearch, closeSongSearch } from "../windows/searchWindow.js";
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
} from "../windows/captureWindow.js";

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

async function ensureStreamCaptureTarget() {
  // The visible Stream Live window IS a valid capture target — never create
  // a second hidden streamLive renderer while it is open.
  if (streamLiveWindow && !streamLiveWindow.isDestroyed()) return;
  if (streamCaptureWindow && !streamCaptureWindow.isDestroyed()) return;
  streamCaptureWindow = await createStreamCaptureWindow();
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

  // User song library (songs.json in userData)
  ipcMain.handle("songs:list", () => listSongs());
  ipcMain.handle("songs:save", (_e, song) => saveSong(song));
  ipcMain.handle("songs:delete", (_e, id) => deleteSong(id));

  // ---- Media / stage presenter ----
  ipcMain.handle("media:getState", () => mediaStore.getState());
  ipcMain.handle("media:addLayer", (_e, comp, type, init) =>
    mediaStore.addLayer(comp, type, init));
  ipcMain.handle("media:addEmptyLayer", (_e, comp, name, index) =>
    mediaStore.addEmptyLayer(comp, name, index));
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
  ipcMain.on("media:take", (_e, comp) => mediaStore.take(comp));
  ipcMain.on("media:clearLive", (_e, comp) => mediaStore.clearLive(comp));
  ipcMain.on("media:setProgramActive", (_e, program, active) =>
    mediaStore.setProgramActive(program, active));
  ipcMain.on("media:setDisplayProgram", (_e, program) =>
    mediaStore.setDisplayProgram(program));
  ipcMain.on("media:setLiveTarget", (_e, comp) =>
    mediaStore.setLiveTarget(comp));
  ipcMain.on("media:setOutputEnabled", (_e, comp, enabled) =>
    mediaStore.setOutputEnabled(comp, enabled));
  ipcMain.on("media:setStreamSource", (_e, source) =>
    mediaStore.setStreamSource(source));
  ipcMain.handle("media:restoreCompositions", (_e, payload) =>
    mediaStore.restoreCompositions(payload));
  ipcMain.on("media:setTransition", (_e, patch) => mediaStore.setTransition(patch));
  // High-frequency clock reports from the control window's media engine
  ipcMain.on("media:timeBatch", (_e, updates) => mediaStore.applyTimeUpdates(updates));
  // Beat/tempo reports from the control window's beat detectors — rebroadcast
  // to every window (including the sender, whose preview/live monitors also
  // render beat-synced shots).
  ipcMain.on("media:beats", (_e, payload) => {
    for (const win of [controlWindow, mediaWindow, previewWindow, liveWindow, localLiveCaptureWindow, streamCaptureWindow, streamLiveWindow, ...displayWindows]) {
      if (win && !win.isDestroyed()) {
        win.webContents.send("media:beats", payload);
      }
    }
  });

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
  ipcMain.handle("app:isAlwaysOnTop", (e) =>
    BrowserWindow.fromWebContents(e.sender)?.isAlwaysOnTop() ?? false
  );
  ipcMain.handle("app:getVersion", () => app.getVersion());
  ipcMain.handle("app:openExternal", (_e, url) => {
    if (typeof url === "string" && /^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
  });
  ipcMain.handle("app:openSongSearch", (_e, url) => openSongSearch(url));
  // Lyrics text sent from the in-app search popup's "Send lyrics" button —
  // forwarded to the control window, which prefills the new-song form.
  ipcMain.on("search:importLyrics", (_e, text) => {
    if (typeof text === "string" && text.trim() && controlWindow && !controlWindow.isDestroyed()) {
      controlWindow.webContents.send("songs:importLyrics", text.slice(0, 50000));
    }
    // Done with the popup — close it to free the renderer process.
    closeSongSearch();
  });

  ipcMain.handle("media:pickFile", (e, kind) =>
    pickMediaFile(kind, BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle("media:pickText", (e) =>
    pickTextFile(BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle("media:pptSlides", (_e, filePath) => pptSlideCount(filePath));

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
  ipcMain.handle("stream:getStatus", () => streamService.getStatus());
  ipcMain.handle("stream:saveKey", (e, payload) => {
    guardStream(e);
    return saveStreamKey(payload?.key, payload?.url);
  });
  ipcMain.handle("stream:removeKey", (e) => {
    guardStream(e);
    return removeStreamKey();
  });
  ipcMain.handle("stream:saveSettings", (e, patch) => {
    guardStream(e);
    return streamService.saveSettings(patch);
  });
  ipcMain.handle("stream:start", (e, settings) => {
    guardStream(e);
    return streamService.start(settings);
  });
  ipcMain.handle("stream:stop", (e) => {
    guardStream(e);
    return streamService.stop();
  });
  // Program master audio: interleaved Float32 PCM chunks from the control
  // window's audio-bus tap, forwarded to ffmpeg's audio stdin pipe. Same
  // sender guard as other stream controls; the service drops chunks when
  // ffmpeg falls behind (bounded latency over unbounded queueing).
  ipcMain.on("stream:audio", (e, pcm) => {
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
  ipcMain.handle("recording:getSources", (e) => {
    guardRecording(e);
    return recordingService.getSources();
  });
  ipcMain.handle("recording:chooseFolder", (e) => {
    guardRecording(e);
    return recordingService.chooseFolder(BrowserWindow.fromWebContents(e.sender));
  });
  ipcMain.handle("recording:start", (e, settings) => {
    guardRecording(e);
    return recordingService.start(settings);
  });
  ipcMain.handle("recording:pause", (e) => {
    guardRecording(e);
    return recordingService.pause();
  });
  ipcMain.handle("recording:resume", (e) => {
    guardRecording(e);
    return recordingService.resume();
  });
  ipcMain.handle("recording:stop", (e) => {
    guardRecording(e);
    return recordingService.stop();
  });
  ipcMain.handle("recording:openFolder", (e, filePath) => {
    guardRecording(e);
    const target = typeof filePath === "string"
      ? recordingService.getStatus().history.find((entry) => entry.filePath === filePath)?.filePath
      : recordingService.getStatus().folder;
    if (target) shell.showItemInFolder(target);
    else return shell.openPath(recordingService.getStatus().folder);
    return true;
  });
  ipcMain.on("recording:audio", (e, pcm) => {
    if (recordingSenderOk(e)) recordingService.writeAudio(pcm);
  });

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
    });
  });
  ipcMain.on("media:closeLive", () => {
    if (liveWindow && !liveWindow.isDestroyed()) liveWindow.close();
    else mediaStore.setWindowFlag("localLive", false);
  });
  ipcMain.on("media:openStreamLive", () => {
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
    });
  });
  ipcMain.on("media:closeStreamLive", () => {
    if (streamLiveWindow && !streamLiveWindow.isDestroyed()) streamLiveWindow.close();
    else mediaStore.setWindowFlag("streamLive", false);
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
  // Stream keys/URLs are session-only — wipe any stored credentials so a
  // key can never silently persist across launches.
  clearStreamCredentials();
  streamService = new StreamService({
    onStatus: broadcastStream,
    capture: {
      ensure: ensureStreamCaptureTarget,
      get: streamWebContents,
      frame: captureFrame,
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
