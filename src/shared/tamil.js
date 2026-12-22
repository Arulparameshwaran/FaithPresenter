/**
 * Tamil → Tanglish (Latin) transliteration + phonetic song search.
 *
 * Search is deliberately forgiving: Tamil and Tanglish are folded to the same
 * "sound key", so spelling variants (aa/a, ee/e, th/t, ch/s, zh/l, …) and
 * small typos all hit the same lyrics. Results are ranked — exact/prefix
 * matches beat loose ones, and title matches beat lyric-line matches.
 */

// Independent vowels 0B85–0B94 (+ ஃ 0B83)
const VOWELS = {
  0x0b83: "h", // ஃ aytham
  0x0b85: "a", // அ
  0x0b86: "aa", // ஆ
  0x0b87: "i", // இ
  0x0b88: "ee", // ஈ
  0x0b89: "u", // உ
  0x0b8a: "oo", // ஊ
  0x0b8e: "e", // எ
  0x0b8f: "e", // ஏ
  0x0b90: "ai", // ஐ
  0x0b92: "o", // ஒ
  0x0b93: "o", // ஓ
  0x0b94: "au", // ஔ
};

// Consonants 0B95–0BB9 + Grantha + dental ṉa (0BA9) — base roman WITHOUT vowel.
const CONS = {
  0x0b95: "k", // க
  0x0b99: "ng", // ங
  0x0b9a: "ch", // ச
  0x0b9c: "j", // ஜ
  0x0b9e: "ny", // ஞ
  0x0b9f: "t", // ட
  0x0ba3: "n", // ண
  0x0ba4: "th", // த
  0x0ba8: "n", // ந
  0x0ba9: "n", // ன (dental ṉa)
  0x0baa: "p", // ப
  0x0bae: "m", // ம
  0x0baf: "y", // ய
  0x0bb0: "r", // ர
  0x0bb1: "r", // ற
  0x0bb2: "l", // ல
  0x0bb3: "l", // ள
  0x0bb4: "zh", // ழ
  0x0bb5: "v", // வ
  0x0bb6: "sh", // ஶ
  0x0bb7: "sh", // ஷ
  0x0bb8: "s", // ஸ
  0x0bb9: "h", // ஹ
};

// Dependent vowel signs 0BBE–0BCC
const SIGNS = {
  0x0bbe: "aa", // ா
  0x0bbf: "i", // ி
  0x0bc0: "ee", // ீ
  0x0bc1: "u", // ு
  0x0bc2: "oo", // ூ
  0x0bc6: "e", // ெ
  0x0bc7: "e", // ே
  0x0bc8: "ai", // ை
  0x0bca: "o", // ொ
  0x0bcb: "o", // ோ
  0x0bcc: "au", // ௌ
};

const PULLI = 0x0bcd; // ் — suppresses the inherent 'a'
const ANUSVARA = 0x0b82; // ஂ

/** Tamil text → lowercase Tanglish. Non-Tamil chars pass through. */
export function toRoman(text) {
  if (!text) return "";
  const chars = [...String(text)];
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const cp = chars[i].codePointAt(0);
    if (VOWELS[cp] != null) {
      out += VOWELS[cp];
      continue;
    }
    if (ANUSVARA === cp) {
      out += "m";
      continue;
    }
    if (SIGNS[cp] != null || cp === PULLI) {
      continue; // consumed with the preceding consonant, or stray
    }
    const cons = CONS[cp];
    if (cons == null) {
      out += chars[i]; // digits, punctuation, Latin — keep as-is
      continue;
    }
    // Look ahead: vowel sign / pulli / nothing decides the vowel.
    const next = chars[i + 1]?.codePointAt(0);
    if (next != null && SIGNS[next] != null) {
      out += cons + SIGNS[next];
      i++; // consume the sign
    } else if (next === PULLI) {
      out += cons;
      i++; // consume pulli — no vowel
    } else {
      out += cons + "a"; // inherent 'a'
    }
  }
  return out;
}

/** Lowercase + keep letters (incl. Tamil marks), numbers; drop punctuation. */
export function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Fold Tamil / Tanglish / Latin text to one phonetic "sound key".
 * Digraph variants, long vowels, voiced consonants and doubled letters collapse:
 *   thaivi / thaeevi / தைவி → "taivi"
 *   thamizh / tamil / தமிழ்  → "tamil"
 * `coarse` additionally ignores vowel quality (a/e/i/o/u → a).
 */
const FOLD_RULES = [
  [/(bh|ch|dh|gh|jh|kh|ph|th|zh|sh)/g, (m) => m[0]], // aspirates → plain
  [/(ng|ny|gn)/g, "n"], // ங / ஞ
  [/\biy/g, "y"], // இயேசு → iyesu → yesu (also matches "Jesus")
  [/c/g, "s"], // ச: ch / c / s
  [/q/g, "k"],
  [/w/g, "v"],
  [/f/g, "p"],
  [/z/g, "l"], // ழ: zh / z / l
  [/j/g, "y"],
  [/g/g, "k"], // voiced/unvoiced are interchangeable in Tanglish
  [/d/g, "t"],
  [/b/g, "p"],
  [/(oo|aa|ee)/g, (m) => m[0]], // long vowels → short
  [/([aeiou])\1+/g, "$1"],
  [/([bklmnpqrstvwxyz])\1+/g, "$1"],
];

export function fold(input, coarse = false) {
  let s = toRoman(String(input ?? ""));
  s = s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // Punctuation separates words (so "word." folds to "word", not "word#46"
  // and word-level typo matching works). '#' is reserved for script tokens.
  s = s.replace(/[^\p{L}\p{N}\s#]/gu, " ").replace(/\s+/g, " ").trim();
  for (const [re, to] of FOLD_RULES) s = s.replace(re, to);
  // Vowel-blind key: catches "unnai"/"unne"/"unnay" and "thevan"/"thivan".
  if (coarse) s = s.replace(/[aeiou]/g, "a").replace(/a+/g, "a");
  // Non-Latin scripts (Telugu, Hindi, …) become stable #<codepoint> tokens,
  // so native-script searches still match instead of collapsing to an empty
  // key. Digits survive re-folding unchanged.
  return s.replace(/[^a-z0-9\s#]/g, (ch) => `#${ch.codePointAt(0)}`);
}

const tokens = (s) => (s ? s.split(" ").filter(Boolean) : []);

/** Bounded Levenshtein — returns max+1 as soon as the budget is exceeded. */
function editDistance(a, b, max) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        cur[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

function tokenQuality(q, qCoarse, word, coarseWord) {
  if (word === q) return 5;
  if (word.startsWith(q)) return 4;
  if (word.includes(q)) return 3;
  if (coarseWord === qCoarse) return 3;
  if (coarseWord.startsWith(qCoarse)) return 2;
  const budget = q.length >= 6 ? 2 : q.length >= 3 ? 1 : 0;
  // Short tokens (codes like "JON") only match exactly/prefix — avoids
  // "john" also dragging in unrelated 3-letter abbreviations.
  if (budget && word.length >= 4 && editDistance(q, word, budget) <= budget) return 1;
  return 0;
}

/** Fold one piece of text into a reusable search field. */
export function prepareField(text) {
  const folded = fold(text);
  const coarse = fold(folded, true);
  return { folded, coarse, words: tokens(folded), coarseWords: tokens(coarse) };
}

/** Fold a user query once, for scoring many fields. */
export function prepareQuery(query) {
  const q = fold(norm(query));
  const qTokens = tokens(q);
  return {
    raw: norm(query),
    q,
    coarse: fold(q, true),
    tokens: qTokens,
    coarseTokens: qTokens.map((t) => fold(t, true)),
  };
}

/** Best score (0–100) for a prepared field against a prepared query. */
export function scoreField(field, prepared) {
  const { folded: f, coarse: fc, words, coarseWords } = field;
  if (!f || !prepared?.q) return 0;
  const { q, coarse: qCoarse, tokens: qTokens, coarseTokens } = prepared;
  let score = 0;
  if (f === q) score = 100;
  else if (f.startsWith(q)) score = 80;
  else if (f.includes(q)) score = 60;
  else if (fc === qCoarse) score = 45;
  else if (fc.includes(qCoarse)) score = 30;

  // Word-level matching: all query words must hit somewhere in the field,
  // in any order (e.g. "nesi unnai" finds "unnai nesikkinren").
  let sum = 0;
  let all = qTokens.length > 0;
  for (let t = 0; t < qTokens.length; t++) {
    const qt = qTokens[t];
    let best = 0;
    for (let i = 0; i < words.length && best < 5; i++) {
      best = Math.max(best, tokenQuality(qt, coarseTokens[t], words[i], coarseWords[i]));
    }
    sum += best;
    if (!best) all = false;
  }
  if (all) score = Math.max(score, Math.min(60, 15 + sum * 5));
  return score;
}

/** Convenience: fold `text` and score it against a prepared query. */
export function scoreText(text, prepared) {
  return scoreField(prepareField(text), prepared);
}

/** Convenience: true when `text` matches the prepared query. */
export function textMatches(text, prepared) {
  return scoreText(text, prepared) > 0;
}

// Folding is the expensive part; cache by song object identity so typing does
// not retransliterate the whole library on every keystroke.
const fieldCache = new WeakMap();

function preparedFields(song) {
  if (!song || typeof song !== "object") return [];
  const cached = fieldCache.get(song);
  if (cached) return cached;

  const fields = [];
  if (song.title) fields.push({ text: song.title, weight: 4 });
  if (song.artist) fields.push({ text: song.artist, weight: 2 });
  for (const s of song.sections || []) {
    if (s?.label) fields.push({ text: s.label, weight: 2 });
    for (const line of s?.lines || []) {
      fields.push({ text: line, weight: 1, match: { section: s.label, line } });
    }
  }
  const prepared = fields.map((f) => ({
    ...prepareField(f.text),
    weight: f.weight,
    match: f.match,
  }));
  fieldCache.set(song, prepared);
  return prepared;
}

/**
 * Ranked song search. Returns [{ song, score, match }] — `match` is the
 * matching lyric line (when one was hit) for the result-list snippet.
 */
export function searchSongs(songs, query) {
  const list = Array.isArray(songs) ? songs : [];
  const prepared = prepareQuery(query);
  if (!prepared.q) return list.map((song) => ({ song, score: 0, match: null }));

  return list
    .map((song) => {
      let score = 0;
      let match = null;
      for (const field of preparedFields(song)) {
        const s = scoreField(field, prepared) * field.weight;
        if (s > score) {
          score = s;
          match = field.match || null;
        }
      }
      return { song, score, match };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score); // stable: ties keep library order
}

/** Everything searchable about a song → one normalized blob. */
export function songSearchBlob(song) {
  const parts = [song?.title, song?.artist];
  for (const s of song?.sections || []) {
    parts.push(s?.label, ...(s?.lines || []));
  }
  const native = parts.filter(Boolean).join(" ");
  return `${norm(native)} ${fold(native)} ${fold(native, true)}`;
}

/** Best matching lyric line (section + line) for a query, or null. */
export function findMatch(song, query) {
  const prepared = prepareQuery(query);
  if (!prepared.q) return null;
  let best = null;
  let bestScore = 0;
  for (const field of preparedFields(song)) {
    if (!field.match) continue; // title / artist / section label
    const score = scoreField(field, prepared);
    if (score > bestScore) {
      bestScore = score;
      best = field.match;
    }
  }
  return best;
}
