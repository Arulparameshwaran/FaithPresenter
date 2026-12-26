const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("electron", {});

contextBridge.exposeInMainWorld("presenter", {
  getState: () => ipcRenderer.invoke("presenter:getState"),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("presenter:state", listener);
    return () => ipcRenderer.removeListener("presenter:state", listener);
  },
  showVerse: (verse) => ipcRenderer.send("presenter:showVerse", verse),
  showText: (slide) => ipcRenderer.send("presenter:showText", slide),
  clearScreen: () => ipcRenderer.send("presenter:clear"),
  setSettings: (patch) => ipcRenderer.send("presenter:setSettings", patch),
  setBrowse: (ctx) => ipcRenderer.send("presenter:setBrowse", ctx),
  listPresets: () => ipcRenderer.invoke("presenter:listPresets"),
  savePreset: (name, settings, media) => ipcRenderer.invoke("presenter:savePreset", { name, settings, media }),
  deletePreset: (name) => ipcRenderer.invoke("presenter:deletePreset", name),
  setMode: (mode) => ipcRenderer.send("presenter:setMode", mode),
  next: () => ipcRenderer.send("presenter:next"),
  prev: () => ipcRenderer.send("presenter:prev"),
});

contextBridge.exposeInMainWorld("appApi", {
  quit: () => ipcRenderer.send("app:quit"),
  reload: () => ipcRenderer.send("app:reload"),
  minimize: () => ipcRenderer.send("app:minimize"),
  toggleFullscreen: () => ipcRenderer.send("app:toggleFullscreen"),
  toggleAlwaysOnTop: () => ipcRenderer.invoke("app:toggleAlwaysOnTop"),
  isAlwaysOnTop: () => ipcRenderer.invoke("app:isAlwaysOnTop"),
  getVersion: () => ipcRenderer.invoke("app:getVersion"),
  openExternal: (url) => ipcRenderer.invoke("app:openExternal", url),
  openSongSearch: (url) => ipcRenderer.invoke("app:openSongSearch", url),
});

contextBridge.exposeInMainWorld("bibleApi", {
  getChapter: (params) => ipcRenderer.invoke("bible:getChapter", params),
  customVersions: () => ipcRenderer.invoke("bible:customVersions"),
  importBible: (payload) => ipcRenderer.invoke("bible:import", payload),
  getLocalIndex: (dir) => ipcRenderer.invoke("bible:localIndex", { dir }),
  getLocalBook: (dir, book) => ipcRenderer.invoke("bible:localChapter", { dir, book }),
});

contextBridge.exposeInMainWorld("songsApi", {
  list: () => ipcRenderer.invoke("songs:list"),
  save: (song) => ipcRenderer.invoke("songs:save", song),
  delete: (id) => ipcRenderer.invoke("songs:delete", id),
  onImportLyrics: (callback) => {
    const listener = (_event, text) => callback(text);
    ipcRenderer.on("songs:importLyrics", listener);
    return () => ipcRenderer.removeListener("songs:importLyrics", listener);
  },
});

contextBridge.exposeInMainWorld("mediaApi", {
  getState: () => ipcRenderer.invoke("media:getState"),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("media:state", listener);
    return () => ipcRenderer.removeListener("media:state", listener);
  },
  addLayer: (comp, type, init) => ipcRenderer.invoke("media:addLayer", comp, type, init),
  addEmptyLayer: (comp, name, index) => ipcRenderer.invoke("media:addEmptyLayer", comp, name, index),
  updateLayer: (comp, id, patch) => ipcRenderer.send("media:updateLayer", comp, id, patch),
  removeLayer: (comp, id) => ipcRenderer.send("media:removeLayer", comp, id),
  duplicateLayer: (comp, id) => ipcRenderer.invoke("media:duplicateLayer", comp, id),
  moveLayer: (comp, id, dir) => ipcRenderer.send("media:moveLayer", comp, id, dir),
  addShot: (comp, layerId, init) => ipcRenderer.invoke("media:addShot", comp, layerId, init),
  duplicateShot: (comp, layerId, shotId) => ipcRenderer.invoke("media:duplicateShot", comp, layerId, shotId),
  removeShot: (comp, layerId, shotId) => ipcRenderer.send("media:removeShot", comp, layerId, shotId),
  moveShot: (comp, srcLayerId, shotId, dstLayerId, toIndex) =>
    ipcRenderer.send("media:moveShot", comp, srcLayerId, shotId, dstLayerId, toIndex),
  selectShot: (comp, layerId, shotId) => ipcRenderer.send("media:selectShot", comp, layerId, shotId),
  updateShot: (comp, layerId, shotId, patch) =>
    ipcRenderer.send("media:updateShot", comp, layerId, shotId, patch),
  take: (comp) => ipcRenderer.send("media:take", comp),
  clearLive: (comp) => ipcRenderer.send("media:clearLive", comp),
  setProgramActive: (program, active) => ipcRenderer.send("media:setProgramActive", program, active),
  setDisplayProgram: (program) => ipcRenderer.send("media:setDisplayProgram", program),
  setLiveTarget: (comp) => ipcRenderer.send("media:setLiveTarget", comp),
  setOutputEnabled: (comp, enabled) => ipcRenderer.send("media:setOutputEnabled", comp, enabled),
  setStreamSource: (source) => ipcRenderer.send("media:setStreamSource", source),
  restoreCompositions: (payload) => ipcRenderer.invoke("media:restoreCompositions", payload),
  setTransition: (patch) => ipcRenderer.send("media:setTransition", patch),
  timeBatch: (updates) => ipcRenderer.send("media:timeBatch", updates),
  sendBeats: (payload) => ipcRenderer.send("media:beats", payload),
  onBeats: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("media:beats", listener);
    return () => ipcRenderer.removeListener("media:beats", listener);
  },
  pickFile: (kind) => ipcRenderer.invoke("media:pickFile", kind),
  // Absolute filesystem path for a dropped File (File.path was removed).
  pathForFile: (file) => (webUtils ? webUtils.getPathForFile(file) : ""),
  pickText: () => ipcRenderer.invoke("media:pickText"),
  pptSlides: (filePath) => ipcRenderer.invoke("media:pptSlides", filePath),
  openPreview: () => ipcRenderer.send("media:openPreview"),
  closePreview: () => ipcRenderer.send("media:closePreview"),
  openLive: () => ipcRenderer.send("media:openLive"),
  closeLive: () => ipcRenderer.send("media:closeLive"),
  openStreamLive: () => ipcRenderer.send("media:openStreamLive"),
  closeStreamLive: () => ipcRenderer.send("media:closeStreamLive"),
  fullscreenLive: () => ipcRenderer.send("media:fullscreenLive"),
  focusMedia: () => ipcRenderer.send("media:focus"),
});

contextBridge.exposeInMainWorld("streamApi", {
  getStatus: () => ipcRenderer.invoke("stream:getStatus"),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("stream:status", listener);
    return () => ipcRenderer.removeListener("stream:status", listener);
  },
  saveKey: (key, url) => ipcRenderer.invoke("stream:saveKey", { key, url }),
  removeKey: () => ipcRenderer.invoke("stream:removeKey"),
  saveSettings: (settings) => ipcRenderer.invoke("stream:saveSettings", settings),
  start: (settings) => ipcRenderer.invoke("stream:start", settings),
  stop: () => ipcRenderer.invoke("stream:stop"),
  sendAudio: (pcm) => ipcRenderer.send("stream:audio", pcm),
});

contextBridge.exposeInMainWorld("recordingApi", {
  getSources: () => ipcRenderer.invoke("recording:getSources"),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("recording:status", listener);
    return () => ipcRenderer.removeListener("recording:status", listener);
  },
  chooseFolder: () => ipcRenderer.invoke("recording:chooseFolder"),
  start: (settings) => ipcRenderer.invoke("recording:start", settings),
  pause: () => ipcRenderer.invoke("recording:pause"),
  resume: () => ipcRenderer.invoke("recording:resume"),
  stop: () => ipcRenderer.invoke("recording:stop"),
  openFolder: (filePath) => ipcRenderer.invoke("recording:openFolder", filePath),
  sendAudio: (pcm) => ipcRenderer.send("recording:audio", pcm),
});
