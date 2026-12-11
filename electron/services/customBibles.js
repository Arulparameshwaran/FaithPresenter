import { app } from "electron";
import path from "node:path";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  existsSync,
} from "node:fs";

/**
 * User-imported Bible versions live in userData/bibles/{id}/:
 *   meta.json   { id, name, short, lang }
 *   index.json  [{code, engName, name, testament, chapters}]
 *   {CODE}.json {code, engName, name, testament, chapters: [[verse,...]]}
 */

function biblesDir() {
  return path.join(app.getPath("userData"), "bibles");
}

function safeId(id) {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(id || "") ? id : null;
}

export function listCustomBibles() {
  const dir = biblesDir();
  if (!existsSync(dir)) return [];
  const out = [];
  for (const id of readdirSync(dir)) {
    const metaPath = path.join(dir, id, "meta.json");
    const indexPath = path.join(dir, id, "index.json");
    if (!existsSync(metaPath) || !existsSync(indexPath)) continue;
    try {
      const meta = JSON.parse(readFileSync(metaPath, "utf8"));
      out.push({
        id: meta.id || id,
        name: meta.name || id,
        short: meta.short || meta.name || id,
        lang: meta.lang || "ta",
        source: "local",
        dir: id,
        custom: true,
      });
    } catch {
      /* skip corrupt version */
    }
  }
  return out;
}

export function importBible({ id, name, short, index, books }) {
  const safe = safeId(id);
  if (!safe) throw new Error("Invalid version id");
  if (!Array.isArray(index) || !books || typeof books !== "object") {
    throw new Error("Invalid bible payload");
  }
  const dir = path.join(biblesDir(), safe);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "meta.json"),
    JSON.stringify({ id: safe, name, short: short || name, lang: "ta" })
  );
  writeFileSync(path.join(dir, "index.json"), JSON.stringify(index));
  for (const [code, doc] of Object.entries(books)) {
    if (!/^[A-Z0-9]{2,3}$/.test(code)) continue;
    writeFileSync(path.join(dir, `${code}.json`), JSON.stringify(doc));
  }
  return {
    id: safe,
    name,
    short: short || name,
    lang: "ta",
    source: "local",
    dir: safe,
    custom: true,
  };
}

export function readLocalIndex(dirId) {
  const safe = safeId(dirId);
  if (!safe) throw new Error("Invalid version dir");
  return JSON.parse(
    readFileSync(path.join(biblesDir(), safe, "index.json"), "utf8")
  );
}

export function readLocalBook(dirId, code) {
  const safe = safeId(dirId);
  if (!safe || !/^[A-Z0-9]{2,3}$/.test(code || "")) {
    throw new Error("Invalid book code");
  }
  return JSON.parse(
    readFileSync(path.join(biblesDir(), safe, `${code}.json`), "utf8")
  );
}
