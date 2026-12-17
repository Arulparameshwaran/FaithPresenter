import { dialog } from "electron";
import path from "node:path";
import { readFile } from "node:fs/promises";

const KIND_FILTERS = {
  image: {
    name: "Images",
    extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"],
  },
  video: {
    name: "Videos",
    extensions: ["mp4", "m4v", "webm", "mov", "mkv", "avi"],
  },
  audio: {
    name: "Audio",
    extensions: ["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus"],
  },
  ppt: {
    name: "PowerPoint",
    extensions: ["pptx", "pptm"], // OOXML zip only — legacy .ppt is unsupported
  },
  media: {
    name: "All Media",
    extensions: [
      "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg",
      "mp4", "m4v", "webm", "mov", "mkv", "avi",
      "mp3", "wav", "ogg", "m4a", "aac", "flac", "opus",
    ],
  },
};

const EXT_KIND = {};
for (const [kind, f] of Object.entries(KIND_FILTERS)) {
  if (kind === "media") continue;
  for (const ext of f.extensions) EXT_KIND[ext] = kind;
}

export function kindForPath(filePath) {
  return EXT_KIND[path.extname(filePath).slice(1).toLowerCase()] || null;
}

/**
 * Opens a file dialog restricted to the given media kind.
 * Returns { path, name, kind } or null when cancelled.
 */
export async function pickMediaFile(kind = "media", win = null) {
  const filter = KIND_FILTERS[kind] || KIND_FILTERS.media;
  const opts = {
    title: "Select media file",
    properties: ["openFile"],
    filters: [filter, KIND_FILTERS.media],
  };
  const result = win
    ? await dialog.showOpenDialog(win, opts)
    : await dialog.showOpenDialog(opts);
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  return { path: filePath, name: path.basename(filePath), kind: kindForPath(filePath) };
}

/** Picks a .txt/.lrc/.srt file and returns { name, content }. */
export async function pickTextFile(win = null) {
  const opts = {
    title: "Select lyrics file",
    properties: ["openFile"],
    filters: [{ name: "Lyrics", extensions: ["txt", "lrc", "srt"] }],
  };
  const result = win
    ? await dialog.showOpenDialog(win, opts)
    : await dialog.showOpenDialog(opts);
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  try {
    const content = await readFile(filePath, "utf8");
    return { name: path.basename(filePath), path: filePath, content };
  } catch {
    return null;
  }
}
