const { contextBridge, ipcRenderer } = require("electron");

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
  setMode: (mode) => ipcRenderer.send("presenter:setMode", mode),
  next: () => ipcRenderer.send("presenter:next"),
  prev: () => ipcRenderer.send("presenter:prev"),
});

contextBridge.exposeInMainWorld("bibleApi", {
  getChapter: (params) => ipcRenderer.invoke("bible:getChapter", params),
  customVersions: () => ipcRenderer.invoke("bible:customVersions"),
  importBible: (payload) => ipcRenderer.invoke("bible:import", payload),
  getLocalIndex: (dir) => ipcRenderer.invoke("bible:localIndex", { dir }),
  getLocalBook: (dir, book) => ipcRenderer.invoke("bible:localChapter", { dir, book }),
});
