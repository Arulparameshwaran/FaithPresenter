const API_BASE = "https://rest.api.bible/v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const bibleIdCache = new Map(); // abbreviation -> { id, at }
const chapterCache = new Map(); // `${bibleId}/${bookId}/${chapter}` -> { verses, at }

async function apiFetch(pathname) {
  const { env } = await import("../config/env.js");
  if (!env.apiBibleKey) {
    throw new Error("API_BIBLE_KEY is not set. Add it to .env (see .env.example).");
  }
  const res = await fetch(`${API_BASE}${pathname}`, {
    headers: { "api-key": env.apiBibleKey, accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`API.Bible request failed: HTTP ${res.status}`);
  }
  return res.json();
}

/** Resolve an abbreviation (e.g. "NKJV") to an API.Bible bible id. */
export async function resolveBibleId(abbreviation) {
  const cached = bibleIdCache.get(abbreviation);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.id;

  const data = await apiFetch(`/bibles?abbreviation=${encodeURIComponent(abbreviation)}`);
  const bible = data?.data?.[0];
  if (!bible?.id) throw new Error(`Bible "${abbreviation}" not found or not available on this API key.`);
  bibleIdCache.set(abbreviation, { id: bible.id, at: Date.now() });
  return bible.id;
}

/**
 * Fetch a chapter and return normalized verses: [{ verse, text }].
 * @param {string} bibleId
 * @param {string} bookId e.g. "JHN"
 * @param {number} chapter
 */
export async function getChapterVerses(bibleId, bookId, chapter) {
  const key = `${bibleId}/${bookId}/${chapter}`;
  const cached = chapterCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.verses;

  const chapterId = `${bookId}.${chapter}`;
  const data = await apiFetch(
    `/bibles/${bibleId}/chapters/${chapterId}` +
      `?content-type=json&include-verse-numbers=false` +
      `&include-chapter-numbers=false&include-titles=false&include-notes=false`
  );
  // Single-chapter endpoint returns data as an object; list endpoints return an array.
  const chapterData = Array.isArray(data?.data) ? data.data[0] : data?.data;
  const content = chapterData?.content;

  let verses;
  if (Array.isArray(content)) {
    verses = parseContentTree(content);
  } else if (typeof content === "string") {
    // Fallback: text content with verse numbers — request again as text
    const textData = await apiFetch(
      `/bibles/${bibleId}/chapters/${chapterId}` +
        `?content-type=text&include-verse-numbers=true` +
        `&include-chapter-numbers=false&include-titles=false&include-notes=false`
    );
    const textChapter = Array.isArray(textData?.data) ? textData.data[0] : textData?.data;
    const text = textChapter?.content ?? "";
    verses = parseVerseText(text);
  } else {
    verses = [];
  }

  chapterCache.set(key, { verses, at: Date.now() });
  return verses;
}

/**
 * Walk the content-type=json tree: blocks contain items, items may be
 * {type:"text", text, attrs:{verseId:"JHN.3.16"}} or nested tag nodes.
 * Group text runs by trailing verse number of verseId.
 */
function parseContentTree(blocks) {
  const byVerse = new Map();

  const walk = (items) => {
    for (const item of items || []) {
      if (item.type === "text" && typeof item.text === "string") {
        const verseId = item.attrs?.verseId;
        const num = verseId ? parseInt(verseId.split(".").pop(), 10) : NaN;
        if (Number.isFinite(num)) {
          byVerse.set(num, (byVerse.get(num) || "") + item.text);
        }
      }
      if (Array.isArray(item.items)) walk(item.items);
    }
  };

  for (const block of blocks) {
    if (Array.isArray(block.items)) walk(block.items);
    else if (block.type === "text") {
      const verseId = block.attrs?.verseId;
      const num = verseId ? parseInt(verseId.split(".").pop(), 10) : NaN;
      if (Number.isFinite(num)) byVerse.set(num, (byVerse.get(num) || "") + block.text);
    }
  }

  return [...byVerse.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([verse, text]) => ({ verse, text: text.replace(/\s+/g, " ").trim() }));
}

/** Parse "1 In the beginning... 2 The earth..." style verse-numbered text. */
function parseVerseText(text) {
  const verses = [];
  // Verse numbers appear as standalone integers followed by space
  const parts = text.split(/(?=\s\d+\s)/).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const m = part.match(/^(\d+)\s+([\s\S]+)$/);
    if (m) verses.push({ verse: parseInt(m[1], 10), text: m[2].replace(/\s+/g, " ").trim() });
    else if (verses.length) verses[verses.length - 1].text += " " + part;
  }
  return verses;
}
