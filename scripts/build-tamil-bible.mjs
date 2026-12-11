#!/usr/bin/env node
/**
 * Converts the BSI Tamil Old Version (1957, public domain) USFM files into
 * per-book JSON consumed by the app at runtime.
 *
 * Source: https://github.com/tfbf/Bible-Tamil-Sathiyavedam-1957
 * Output: public/bible/ta_bsi_ov/{BOOK_CODE}.json + index.json
 *
 * Usage: node scripts/build-tamil-bible.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, "../public/bible/ta_bsi_ov");
const REPO = "https://raw.githubusercontent.com/tfbf/Bible-Tamil-Sathiyavedam-1957/master/usfm";

// Canonical book order: [usfmFileCode, bookCode, englishName, testament]
const BOOKS = [
  ["GEN", "GEN", "Genesis", "OT"], ["EXO", "EXO", "Exodus", "OT"],
  ["LEV", "LEV", "Leviticus", "OT"], ["NUM", "NUM", "Numbers", "OT"],
  ["DEU", "DEU", "Deuteronomy", "OT"], ["JOS", "JOS", "Joshua", "OT"],
  ["JDG", "JDG", "Judges", "OT"], ["RUT", "RUT", "Ruth", "OT"],
  ["1SA", "1SA", "1 Samuel", "OT"], ["2SA", "2SA", "2 Samuel", "OT"],
  ["1KI", "1KI", "1 Kings", "OT"], ["2KI", "2KI", "2 Kings", "OT"],
  ["1CH", "1CH", "1 Chronicles", "OT"], ["2CH", "2CH", "2 Chronicles", "OT"],
  ["EZR", "EZR", "Ezra", "OT"], ["NEH", "NEH", "Nehemiah", "OT"],
  ["EST", "EST", "Esther", "OT"], ["JOB", "JOB", "Job", "OT"],
  ["PSA", "PSA", "Psalms", "OT"], ["PRO", "PRO", "Proverbs", "OT"],
  ["ECC", "ECC", "Ecclesiastes", "OT"], ["SNG", "SNG", "Song of Solomon", "OT"],
  ["ISA", "ISA", "Isaiah", "OT"], ["JER", "JER", "Jeremiah", "OT"],
  ["LAM", "LAM", "Lamentations", "OT"], ["EZK", "EZK", "Ezekiel", "OT"],
  ["DAN", "DAN", "Daniel", "OT"], ["HOS", "HOS", "Hosea", "OT"],
  ["JOL", "JOL", "Joel", "OT"], ["AMO", "AMO", "Amos", "OT"],
  ["OBA", "OBA", "Obadiah", "OT"], ["JON", "JON", "Jonah", "OT"],
  ["MIC", "MIC", "Micah", "OT"], ["NAM", "NAM", "Nahum", "OT"],
  ["HAB", "HAB", "Habakkuk", "OT"], ["ZEP", "ZEP", "Zephaniah", "OT"],
  ["HAG", "HAG", "Haggai", "OT"], ["ZEC", "ZEC", "Zechariah", "OT"],
  ["MAL", "MAL", "Malachi", "OT"],
  ["MAT", "MAT", "Matthew", "NT"], ["MRK", "MRK", "Mark", "NT"],
  ["LUK", "LUK", "Luke", "NT"], ["JHN", "JHN", "John", "NT"],
  ["ACT", "ACT", "Acts", "NT"], ["ROM", "ROM", "Romans", "NT"],
  ["1CO", "1CO", "1 Corinthians", "NT"], ["2CO", "2CO", "2 Corinthians", "NT"],
  ["GAL", "GAL", "Galatians", "NT"], ["EPH", "EPH", "Ephesians", "NT"],
  ["PHP", "PHP", "Philippians", "NT"], ["COL", "COL", "Colossians", "NT"],
  ["1TH", "1TH", "1 Thessalonians", "NT"], ["2TH", "2TH", "2 Thessalonians", "NT"],
  ["1TI", "1TI", "1 Timothy", "NT"], ["2TI", "2TI", "2 Timothy", "NT"],
  ["TIT", "TIT", "Titus", "NT"], ["PHM", "PHM", "Philemon", "NT"],
  ["HEB", "HEB", "Hebrews", "NT"], ["JAS", "JAS", "James", "NT"],
  ["1PE", "1PE", "1 Peter", "NT"], ["2PE", "2PE", "2 Peter", "NT"],
  ["1JN", "1JN", "1 John", "NT"], ["2JN", "2JN", "2 John", "NT"],
  ["3JN", "3JN", "3 John", "NT"], ["JUD", "JUD", "Jude", "NT"],
  ["REV", "REV", "Revelation", "NT"],
];

const FILE_NAMES = {
  GEN: "01_GENFBta.usfm", EXO: "02_EXOFBta.usfm", LEV: "03_LEVFBta.usfm",
  NUM: "04_NUMFBta.usfm", DEU: "05_DEUFBta.usfm", JOS: "06_JOSFBta.usfm",
  JDG: "07_JDGFBta.usfm", RUT: "08_RUTFBta.usfm", "1SA": "09_1SAFBta.usfm",
  "2SA": "10_2SAFBta.usfm", "1KI": "11_1KIFBta.usfm", "2KI": "12_2KIFBta.usfm",
  "1CH": "13_1CHFBta.usfm", "2CH": "14_2CHFBta.usfm", EZR: "15_EZRFBta.usfm",
  NEH: "16_NEHFBta.usfm", EST: "17_ESTFBta.usfm", JOB: "18_JOBFBta.usfm",
  PSA: "19_PSAFBta.usfm", PRO: "20_PROFBta.usfm", ECC: "21_ECCFBta.usfm",
  SNG: "22_SNGFBta.usfm", ISA: "23_ISAFBta.usfm", JER: "24_JERFBta.usfm",
  LAM: "25_LAMFBta.usfm", EZK: "26_EZKFBta.usfm", DAN: "27_DANFBta.usfm",
  HOS: "28_HOSFBta.usfm", JOL: "29_JOLFBta.usfm", AMO: "30_AMOFBta.usfm",
  OBA: "31_OBAFBta.usfm", JON: "32_JONFBta.usfm", MIC: "33_MICFBta.usfm",
  NAM: "34_NAMFBta.usfm", HAB: "35_HABFBta.usfm", ZEP: "36_ZEPFBta.usfm",
  HAG: "37_HAGFBta.usfm", ZEC: "38_ZECFBta.usfm", MAL: "39_MALFBta.usfm",
  MAT: "41_MATFBta.usfm", MRK: "42_MRKFBta.usfm", LUK: "43_LUKFBta.usfm",
  JHN: "44_JHNFBta.usfm", ACT: "45_ACTFBta.usfm", ROM: "46_ROMFBta.usfm",
  "1CO": "47_1COFBta.usfm", "2CO": "48_2COFBta.usfm", GAL: "49_GALFBta.usfm",
  EPH: "50_EPHFBta.usfm", PHP: "51_PHPFBta.usfm", COL: "52_COLFBta.usfm",
  "1TH": "53_1THFBta.usfm", "2TH": "54_2THFBta.usfm", "1TI": "55_1TIFBta.usfm",
  "2TI": "56_2TIFBta.usfm", TIT: "57_TITFBta.usfm", PHM: "58_PHMFBta.usfm",
  HEB: "59_HEBFBta.usfm", JAS: "60_JASFBta.usfm", "1PE": "61_1PEFBta.usfm",
  "2PE": "62_2PEFBta.usfm", "1JN": "63_1JNFBta.usfm", "2JN": "64_2JNFBta.usfm",
  "3JN": "65_3JNFBta.usfm", JUD: "66_JUDFBta.usfm", REV: "67_REVFBta.usfm",
};

/** Strip USFM footnote/cross-ref blocks and inline markers, keep verse text. */
function cleanVerseText(raw) {
  let text = raw;
  // Remove footnote blocks \f ... \f* and cross-reference blocks \x ... \x*
  text = text.replace(/\\[fx]\b[^]*?\\[fx]\*/g, " ");
  // Remove remaining marker tokens (\wj, \k, \add, \+ etc.) but keep their text
  text = text.replace(/\\[a-zA-Z][a-zA-Z0-9]*\*?/g, " ");
  text = text.replace(/\\\+/g, " ");
  // Collapse whitespace
  return text.replace(/\s+/g, " ").trim();
}

/** Extract display name from \h or \toc1 marker lines. */
function extractName(usfm) {
  for (const line of usfm.split("\n")) {
    const m = line.match(/^\\(?:h|toc1|mt1)\s+(.+)$/);
    if (m) return cleanVerseText(m[1]);
  }
  return null;
}

// Names that can't be derived by suffix stripping (Tamil sandhi irregularities)
const NAME_OVERRIDES = {
  RUT: "ரூத்",
};

/**
 * The \mt1 header is an inflected running-header form (e.g. "கொரிந்தியருக்கு",
 * "நாளாகமத்தின்"). Convert it back to the citation form used in book lists.
 */
function normalizeBookName(code, name) {
  if (NAME_OVERRIDES[code]) return NAME_OVERRIDES[code];
  const suffixes = [
    ["யாருக்கு", "யர்"],
    ["யுவுக்கு", "யு"],
    ["ுவுக்கு", "ு"],
    ["னுக்கு", "ன்"],
    ["ருக்கு", "ர்கள்"],
    ["களின்", "கள்"],
    ["த்தின்", "ம்"],
    ["ின்", ""],
  ];
  for (const [from, to] of suffixes) {
    if (name.endsWith(from)) return name.slice(0, name.length - from.length) + to;
  }
  return name;
}

function parseUsfm(usfm) {
  const chapters = [];
  let chapter = null;
  let verseNum = null;
  let buffer = "";

  const flushVerse = () => {
    if (verseNum !== null && buffer.trim()) {
      const idx = verseNum - 1;
      while (chapter[idx] === undefined) chapter[idx] = "";
      // Some verses may be split across markers; join safely
      chapter[idx] = chapter[idx] ? chapter[idx] + " " + cleanVerseText(buffer) : cleanVerseText(buffer);
    }
    buffer = "";
    verseNum = null;
  };

  for (const rawLine of usfm.split("\n")) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;

    const cMatch = line.match(/^\\c\s+(\d+)/);
    if (cMatch) {
      flushVerse();
      chapter = [];
      chapters.push(chapter);
      continue;
    }
    const vMatch = line.match(/^\\v\s+(\d+)(.*)$/);
    if (vMatch) {
      flushVerse();
      verseNum = parseInt(vMatch[1], 10);
      buffer = vMatch[2] || "";
      continue;
    }
    // Structural markers (\p, \q, \m, \s1.., \li, \nb, headings) -> space separator
    if (/^\\[a-zA-Z]/.test(line)) {
      if (verseNum !== null) buffer += " ";
      continue;
    }
    // Plain text line -> part of current verse
    if (verseNum !== null) buffer += " " + line;
  }
  flushVerse();

  // Normalize: chapters is array of arrays indexed by chapter-1; verses arrays may be sparse
  return chapters.map((ch) => ch.map((v) => v ?? ""));
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const index = [];

  for (const [usfmCode, bookCode, engName, testament] of BOOKS) {
    const file = FILE_NAMES[usfmCode];
    const url = `${REPO}/${file}`;
    process.stdout.write(`Fetching ${bookCode}... `);
    const usfm = await fetchText(url);
    const chapters = parseUsfm(usfm);
    let name = normalizeBookName(bookCode, extractName(usfm) || engName);
    // Numbered books (1SA, 2JN, ...) need their ordinal prefix for display
    const ordinal = bookCode.match(/^(\d)/);
    if (ordinal && !name.startsWith(ordinal[1])) {
      name = `${ordinal[1]} ${name}`;
    }

    const out = { code: bookCode, engName, name, testament, chapters };
    await writeFile(path.join(OUT_DIR, `${bookCode}.json`), JSON.stringify(out));
    index.push({
      code: bookCode, engName, name, testament,
      chapters: chapters.length,
    });
    console.log(`${chapters.length} chapters`);
  }

  await writeFile(path.join(OUT_DIR, "index.json"), JSON.stringify(index));
  console.log(`\nDone. ${index.length} books written to ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
