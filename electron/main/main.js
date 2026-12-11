import { app, ipcMain } from "electron";
import path from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createControlWindow } from "../windows/controlWindow.js";
import { createDisplayWindows } from "../windows/displayWindow.js";
import { PresenterStore } from "../state/presenterStore.js";
import { resolveBibleId, getChapterVerses } from "../services/apiBible.js";
import { listCustomBibles, importBible, readLocalIndex, readLocalBook } from "../services/customBibles.js";

let controlWindow;
let displayWindows = [];
let store;
let settingsPath;
let saveTimer = null;

function loadSettings() {
  try {
    return JSON.parse(readFileSync(settingsPath, "utf8"));
  } catch {
    return null;
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      mkdirSync(path.dirname(settingsPath), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify(store.state.settings));
    } catch (err) {
      console.error("Failed to save display settings:", err);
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

function registerIpc() {
  store.onChange((state) => {
    broadcast(state);
    scheduleSave();
  });

  ipcMain.handle("presenter:getState", () => store.getState());
  ipcMain.on("presenter:showVerse", (_e, verse) => store.setSlide(verse));
  ipcMain.on("presenter:showText", (_e, slide) => store.setSlide(slide));
  ipcMain.on("presenter:clear", () => store.clear());
  ipcMain.on("presenter:setMode", (_e, mode) => store.setMode(mode));
  ipcMain.on("presenter:setSettings", (_e, patch) => store.setSettings(patch));
  ipcMain.on("presenter:setBrowse", (_e, ctx) => store.setBrowse(ctx));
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
}

app.whenReady().then(async () => {
  settingsPath = path.join(app.getPath("userData"), "display-settings.json");
  store = new PresenterStore(loadSettings());
  registerIpc();
  controlWindow = await createControlWindow();
  displayWindows = await createDisplayWindows();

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
    app.quit();
  }
});
