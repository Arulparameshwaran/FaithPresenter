/**
 * Tamil → Tanglish (Latin) transliteration + text normalization for search.
 *
 * Best-effort phonetic mapping — Tamil has no perfect 1:1 Latin spelling,
 * so this covers the common song-vocabulary spellings users actually type
 * ("unnai", "thalaivi", "snegidhi"…). Search also works on native Tamil
 * typed directly, so misses are rare in practice.
 */

// Independent vowels 0B85–0B94 (+ ஃ 0B83)
const VOWELS = {
  0x0b83: "k", // ஃ aytham
  0x0b85: "a", // அ
  0x0b86: "aa", // ஆ
  0x0b87: "i", // இ
  0x0b88: "ee", // ஈ
  0x0b89: "u", // உ
  0x0b8a: "oo", // ஊ
  0x0b8e: "e", // எ
  0x0b8f: "ee", // ஏ
  0x0b90: "ai", // ஐ
  0x0b92: "o", // ஒ
  0x0b93: "oo", // ஓ
  0x0b94: "au", // ஔ
};

// Consonants 0B95–0BB9 + Grantha 0BB6–0BB9 — base roman WITHOUT vowel.
const CONS = {
  0x0b95: "k", // க
  0x0b99: "ng", // ங
  0x0b9a: "c", // ச
  0x0b9e: "ny", // ஞ
  0x0b9f: "t", // ட
  0x0ba3: "n", // ண
  0x0ba4: "th", // த
  0x0ba8: "n", // ந
  0x0baa: "p", // ப
  0x0bae: "m", // ம
  0x0baf: "y", // ய
  0x0bb0: "r", // ர
  0x0bb2: "l", // ல
  0x0bb5: "v", // வ
  0x0bb4: "z", // ழ
  0x0bb3: "l", // ள
  0x0bb1: "r", // ற
  0x0bb6: "sha", // ஶ
  0x0bb7: "ssa", // ஷ
  0x0bb8: "s", // ஸ
  0x0bb9: "h", // ஹ
  0x0ba9: "n", // ன (dental ṉa)
};

// Dependent vowel signs 0BBE–0BCD
const SIGNS = {
  0x0bbe: "a", // ா
  0x0bbf: "i", // ி
  0x0bc0: "ee", // ீ
  0x0bc1: "u", // ு
  0x0bc2: "oo", // ூ
  0x0bc6: "e", // ெ
  0x0bc7: "ee", // ே
  0x0bc8: "ai", // ை
  0x0bca: "o", // ொ
  0x0bcb: "oo", // ோ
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

/** Lowercase + collapse punctuation/whitespace for forgiving search. */
export function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Everything searchable about a song → one normalized blob
 *  (native text + romanized text, so both "உன்னை" and "unnai" hit). */
export function songSearchBlob(song) {
  const parts = [song?.title, song?.artist];
  for (const s of song?.sections || []) {
    parts.push(s.label, ...(s.lines || []));
  }
  const native = parts.filter(Boolean).join(" ");
  return `${norm(native)} ${norm(toRoman(native))}`;
}

/** Find the first lyric line matching the query (native or romanized). */
export function findMatch(song, query) {
  const q = norm(query);
  if (!q) return null;
  const rq = norm(toRoman(query));
  for (const s of song?.sections || []) {
    for (const line of s.lines || []) {
      const n = norm(line);
      const r = norm(toRoman(line));
      if (n.includes(q) || r.includes(q) || (rq && r.includes(rq))) {
        return { section: s.label, line };
      }
    }
  }
  return null;
}
