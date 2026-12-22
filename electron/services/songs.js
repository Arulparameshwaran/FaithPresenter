import { app } from "electron";
import path from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

/**
 * User song library — single JSON file in userData/songs.json.
 * Each entry:
 *   { id, title, artist, sections: [{label, lines:[]}], createdAt, updatedAt }
 */

function songsPath() {
  return path.join(app.getPath("userData"), "songs.json");
}

function readAll() {
  try {
    const list = JSON.parse(readFileSync(songsPath(), "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeAll(list) {
  try {
    mkdirSync(path.dirname(songsPath()), { recursive: true });
    writeFileSync(songsPath(), JSON.stringify(list));
  } catch (err) {
    console.error("Failed to save songs:", err);
  }
}

const DEFAULT_SECTION_RE = /^section\s+\d+$/i;

function cleanSong(song) {
  if (!song || typeof song !== "object") return null;
  const title = String(song.title || "").trim();
  if (!title) return null;
  const sections = (Array.isArray(song.sections) ? song.sections : [])
    .map((s) => {
      const label = String(s?.label || "Section").trim() || "Section";
      let lines = (Array.isArray(s?.lines) ? s.lines : [])
        .map((l) => String(l ?? "").trim())
        .filter(Boolean);
      // Drop a duplicated auto-generated label that older edits saved as a
      // lyric line (e.g. label "Section 1" + first line "Section 1").
      if (
        DEFAULT_SECTION_RE.test(label) &&
        lines.length &&
        lines[0].toLowerCase() === label.toLowerCase()
      ) {
        lines = lines.slice(1);
      }
      return { label, lines };
    })
    .filter((s) => s.lines.length > 0);
  return {
    id: String(song.id || `s_${Date.now().toString(36)}`),
    title,
    artist: String(song.artist || "").trim(),
    sections,
    createdAt: song.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
}

export function listSongs() {
  return readAll()
    .map(cleanSong)
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function saveSong(song) {
  const clean = cleanSong(song);
  if (!clean) throw new Error("Song needs a title and at least one lyric line");
  const list = readAll();
  const i = list.findIndex((s) => s.id === clean.id);
  if (i >= 0) list[i] = clean;
  else list.push(clean);
  writeAll(list);
  return clean;
}

export function deleteSong(id) {
  const list = readAll().filter((s) => s.id !== id);
  writeAll(list);
  return listSongs();
}
