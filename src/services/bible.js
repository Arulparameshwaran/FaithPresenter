/**
 * Bible content access for the control window.
 *
 * Two sources:
 *  - "local": static JSON under public/bible/{dir}/ (offline, e.g. Tamil BSI OV)
 *  - "api":   API.Bible via the Electron main process (e.g. English NKJV)
 *
 * Add a translation by appending to TRANSLATIONS.
 */

export const TRANSLATIONS = [
  {
    id: "ta_bsi_ov",
    name: "தமிழ் பைபிள் (பி.எஸ்.ஐ – பழைய பதிப்பு)",
    short: "Tamil BSI",
    lang: "ta",
    source: "local",
    dir: "ta_bsi_ov",
  },
  {
    id: "en_nkjv",
    name: "English (NKJV)",
    short: "NKJV",
    lang: "en",
    source: "api",
    abbreviation: "NKJV",
  },
];

// Canonical 66-book table used for API translations (API book ids are these codes).
export const CANONICAL_BOOKS = [
  ["GEN", "Genesis", "OT", 50], ["EXO", "Exodus", "OT", 40],
  ["LEV", "Leviticus", "OT", 27], ["NUM", "Numbers", "OT", 36],
  ["DEU", "Deuteronomy", "OT", 34], ["JOS", "Joshua", "OT", 24],
  ["JDG", "Judges", "OT", 21], ["RUT", "Ruth", "OT", 4],
  ["1SA", "1 Samuel", "OT", 31], ["2SA", "2 Samuel", "OT", 24],
  ["1KI", "1 Kings", "OT", 22], ["2KI", "2 Kings", "OT", 25],
  ["1CH", "1 Chronicles", "OT", 29], ["2CH", "2 Chronicles", "OT", 36],
  ["EZR", "Ezra", "OT", 10], ["NEH", "Nehemiah", "OT", 13],
  ["EST", "Esther", "OT", 10], ["JOB", "Job", "OT", 42],
  ["PSA", "Psalms", "OT", 150], ["PRO", "Proverbs", "OT", 31],
  ["ECC", "Ecclesiastes", "OT", 12], ["SNG", "Song of Solomon", "OT", 8],
  ["ISA", "Isaiah", "OT", 66], ["JER", "Jeremiah", "OT", 52],
  ["LAM", "Lamentations", "OT", 5], ["EZK", "Ezekiel", "OT", 48],
  ["DAN", "Daniel", "OT", 12], ["HOS", "Hosea", "OT", 14],
  ["JOL", "Joel", "OT", 3], ["AMO", "Amos", "OT", 9],
  ["OBA", "Obadiah", "OT", 1], ["JON", "Jonah", "OT", 4],
  ["MIC", "Micah", "OT", 7], ["NAM", "Nahum", "OT", 3],
  ["HAB", "Habakkuk", "OT", 3], ["ZEP", "Zephaniah", "OT", 3],
  ["HAG", "Haggai", "OT", 2], ["ZEC", "Zechariah", "OT", 14],
  ["MAL", "Malachi", "OT", 4],
  ["MAT", "Matthew", "NT", 28], ["MRK", "Mark", "NT", 16],
  ["LUK", "Luke", "NT", 24], ["JHN", "John", "NT", 21],
  ["ACT", "Acts", "NT", 28], ["ROM", "Romans", "NT", 16],
  ["1CO", "1 Corinthians", "NT", 16], ["2CO", "2 Corinthians", "NT", 13],
  ["GAL", "Galatians", "NT", 6], ["EPH", "Ephesians", "NT", 6],
  ["PHP", "Philippians", "NT", 4], ["COL", "Colossians", "NT", 4],
  ["1TH", "1 Thessalonians", "NT", 5], ["2TH", "2 Thessalonians", "NT", 3],
  ["1TI", "1 Timothy", "NT", 6], ["2TI", "2 Timothy", "NT", 4],
  ["TIT", "Titus", "NT", 3], ["PHM", "Philemon", "NT", 1],
  ["HEB", "Hebrews", "NT", 13], ["JAS", "James", "NT", 5],
  ["1PE", "1 Peter", "NT", 5], ["2PE", "2 Peter", "NT", 3],
  ["1JN", "1 John", "NT", 5], ["2JN", "2 John", "NT", 1],
  ["3JN", "3 John", "NT", 1], ["JUD", "Jude", "NT", 1],
  ["REV", "Revelation", "NT", 22],
];

const base = () => `${import.meta.env.BASE_URL}bible`;
const bookCache = new Map(); // `${dir}/${code}` -> parsed book json
const indexCache = new Map(); // dir -> index array
let customTranslations = [];
let customLoad = null;

/**
 * User-added translations live in public/bible/versions.json:
 *   [{ "id": "ta_kjv", "name": "தமிழ் KJV", "short": "Tamil KJV",
 *      "lang": "ta", "source": "local", "dir": "ta_kjv" },
 *      { "id": "en_niv", "name": "English (NIV)", "short": "NIV",
 *      "lang": "en", "source": "api", "abbreviation": "NIV" }]
 * "local" needs public/bible/{dir}/index.json + {CODE}.json files;
 * "api" needs an API.Bible abbreviation and API_BIBLE_KEY in .env.
 * Missing/invalid file is ignored silently.
 */
export function loadCustomTranslations() {
  if (!customLoad) {
    customLoad = fetch(`${base()}/versions.json`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        customTranslations = Array.isArray(list)
          ? list.filter(
              (t) =>
                t &&
                t.id &&
                t.name &&
                ((t.source === "api" && t.abbreviation) || t.dir)
            )
          : [];
      })
      .catch(() => {
        customTranslations = [];
      });
  }
  return customLoad;
}

export function getAllTranslations() {
  return [...TRANSLATIONS, ...customTranslations];
}

export function getTranslation(id) {
  return getAllTranslations().find((t) => t.id === id) || TRANSLATIONS[0];
}

/** Normalized book entry: { code, name, engName, testament, chapters } */
export async function listBooks(translation) {
  if (translation.custom) {
    // Imported versions live in userData — read via main process
    const index = await window.bibleApi.getLocalIndex(translation.dir);
    return index.map((b) => ({
      code: b.code, name: b.name, engName: b.engName,
      testament: b.testament, chapters: b.chapters,
    }));
  }
  if (translation.source === "local") {
    let index = indexCache.get(translation.dir);
    if (!index) {
      const res = await fetch(`${base()}/${translation.dir}/index.json`);
      if (!res.ok) throw new Error(`Bible index not found for ${translation.id}`);
      index = await res.json();
      indexCache.set(translation.dir, index);
    }
    return index.map((b) => ({
      code: b.code, name: b.name, engName: b.engName,
      testament: b.testament, chapters: b.chapters,
    }));
  }
  // API translations: use canonical English table
  return CANONICAL_BOOKS.map(([code, name, testament, chapters]) => ({
    code, name, engName: name, testament, chapters,
  }));
}

/**
 * Fetch one chapter.
 * @returns {Promise<{bookName:string, verses:Array<{verse:number,text:string}>}>}
 */
export async function getChapter(translation, bookCode, chapter) {
  if (translation.custom) {
    const book = await window.bibleApi.getLocalBook(translation.dir, bookCode);
    const texts = book.chapters[chapter - 1] || [];
    return {
      bookName: book.name || book.engName,
      verses: texts.map((text, i) => ({ verse: i + 1, text })),
    };
  }
  if (translation.source === "local") {
    const cacheKey = `${translation.dir}/${bookCode}`;
    let book = bookCache.get(cacheKey);
    if (!book) {
      const res = await fetch(`${base()}/${translation.dir}/${bookCode}.json`);
      if (!res.ok) throw new Error(`Book ${bookCode} not found`);
      book = await res.json();
      bookCache.set(cacheKey, book);
    }
    const texts = book.chapters[chapter - 1] || [];
    return {
      bookName: book.name || book.engName,
      verses: texts.map((text, i) => ({ verse: i + 1, text })),
    };
  }

  // API source via main process
  const result = await window.bibleApi.getChapter({
    translationId: translation.id,
    abbreviation: translation.abbreviation,
    book: bookCode,
    chapter,
  });
  const meta = CANONICAL_BOOKS.find(([code]) => code === bookCode);
  return { bookName: meta?.[1] || bookCode, verses: result.verses || [] };
}

/**
 * Parse a single-file Bible JSON ({Book: [{Chapter: [{Verse: [{Verseid, Verse}]}]}]})
 * into the per-book docs the app stores. Book order must be canonical (66 books).
 */
export async function parseSingleFileBible(text) {
  const data = JSON.parse(text);
  const books = data?.Book;
  if (!Array.isArray(books) || books.length !== CANONICAL_BOOKS.length) {
    throw new Error(`Unrecognized Bible file — expected {"Book": [...${CANONICAL_BOOKS.length} books...]}`);
  }

  // Prefer existing Tamil names; fall back to English
  let taNames = {};
  try {
    const res = await fetch(`${base()}/ta_bsi_ov/index.json`);
    if (res.ok) {
      for (const b of await res.json()) taNames[b.code] = b.name;
    }
  } catch { /* names optional */ }

  const index = [];
  const docs = {};
  books.forEach((b, i) => {
    const [code, engName, testament] = CANONICAL_BOOKS[i];
    const name = taNames[code] || engName;
    const chapters = (b.Chapter || []).map((ch) =>
      (ch.Verse || []).map((v) => v.Verse)
    );
    docs[code] = { code, engName, name, testament, chapters };
    index.push({ code, engName, name, testament, chapters: chapters.length });
  });
  return { index, books: docs };
}

/** Import a single-file Bible JSON; returns the new translation entry. */
export async function importBibleFile({ name, text }) {
  const { index, books } = await parseSingleFileBible(text);
  const id = `custom_${Date.now().toString(36)}`;
  return window.bibleApi.importBible({
    id,
    name,
    short: name,
    index,
    books,
  });
}
