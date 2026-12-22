import assert from "node:assert/strict";
import {
  fold,
  searchSongs,
  findMatch,
  prepareField,
  prepareQuery,
  scoreField,
  scoreText,
  textMatches,
} from "../src/shared/tamil.js";

const songs = [
  {
    id: "1", title: "இயேசு நல்லவர்", artist: "",
    sections: [{ label: "Verse 1", lines: ["உன்னை நேசிக்கிறேன்", "இயேசு என் நல்லவர்"] }],
  },
  {
    id: "2", title: "Thamizh Song", artist: "",
    sections: [{ label: "Chorus", lines: ["தமிழ் சொற்கள் இங்கே", "தேவன் கிருபை உண்டு"] }],
  },
  {
    id: "3", title: "Unnai", artist: "Singer",
    sections: [{ label: "Verse", lines: ["நான் உன்னை நேசிக்கிறேன்"] }],
  },
  {
    id: "4", title: "యేసు", artist: "",
    sections: [{ label: "Verse", lines: ["నీవు నన్ను ప్రేమిస్తున్నావు"] }],
  },
];

const ids = (q) => searchSongs(songs, q).map((r) => r.song.id);

// Spelling variants and native Tamil input hit the same sound key.
assert.deepEqual(ids("unnai"), ["3", "1"]);
assert.deepEqual(ids("unna"), ["3", "1"]);
assert.deepEqual(ids("unnay"), ["3", "1"]);
assert.deepEqual(ids("உன்னை"), ["3", "1"]);
assert.deepEqual(ids("nesi unnai"), ["1", "3"]);
assert.deepEqual(ids("thevan"), ["2"]);
assert.deepEqual(ids("devan"), ["2"]);
assert.deepEqual(ids("kirubai"), ["2"]);
assert.deepEqual(ids("thamizh"), ["2"]);
assert.deepEqual(ids("tamil"), ["2"]);
assert.deepEqual(ids("yesu"), ["1"]);
assert.deepEqual(ids("jesus"), ["1"]);
assert.deepEqual(ids("iyesu"), ["1"]);
assert.deepEqual(ids("యేసు"), ["4"]);
assert.deepEqual(ids("thalaivi"), []);
assert.deepEqual(ids("xyzzy"), []);

// Folding is stable when re-applied to an already-folded key.
assert.equal(fold(fold("யேசு"), true), fold("யேசு", true));

// The result snippet comes from the best-matching lyric line.
assert.deepEqual(findMatch(songs[2], "nesi"), {
  section: "Verse", line: "நான் உன்னை நேசிக்கிறேன்",
});

// --- Verse search (VersesPanel logic) --------------------------------------
const verses = [
  { verse: 1, text: "ஆதியிலே தேவன் வானத்தையும் பூமியையும் சிருஷ்டித்தார்." },
  { verse: 16, text: "தேவன் தம்முடைய ஒரே பிள்ளையைத் தந்தருளினார்." },
  { verse: 2, text: "பூமியானது வெற்றுமையும் வெறுமையுமாய் இருந்தது." },
  { verse: 3, text: "தேவன்: வெளிச்சம் உண்டாகக்கடவது என்றார்." },
];

const verseMatches = (q) => {
  const prepared = prepareQuery(q);
  return verses
    .filter(
      (v) =>
        String(v.verse).includes(prepared.raw) ||
        scoreField(prepareField(v.text), prepared) > 0
    )
    .map((v) => v.verse);
};

assert.deepEqual(verseMatches("devan"), [1, 16, 3]);
assert.deepEqual(verseMatches("thevan"), [1, 16, 3]);
assert.deepEqual(verseMatches("தேவன்"), [1, 16, 3]);
assert.deepEqual(verseMatches("devan tan pillai"), [16]);
assert.deepEqual(verseMatches("velicham"), [3]);
assert.deepEqual(verseMatches("velisam"), [3]); // phonetic variant
assert.deepEqual(verseMatches("siruttithar"), [1]); // typo + trailing punctuation
assert.deepEqual(verseMatches("16"), [16]); // verse number
assert.deepEqual(verseMatches("xyzzy"), []);
assert.ok(scoreText(verses[0].text, prepareQuery("devan")) > 0);
assert.ok(textMatches(verses[3].text, prepareQuery("velicham")));

// --- Book search (Sidebar logic) -------------------------------------------
const books = [
  { code: "GEN", name: "ஆதியாகமம்", engName: "Genesis" },
  { code: "JHN", name: "யோவான்", engName: "John" },
  { code: "JON", name: "யோனா", engName: "Jonah" },
  { code: "PSA", name: "சங்கீதம்", engName: "Psalms" },
];

const bookMatches = (q) => {
  const prepared = prepareQuery(q);
  return books
    .filter((b) =>
      [b.name, b.engName, b.code]
        .filter(Boolean)
        .some((t) => scoreField(prepareField(t), prepared) > 0)
    )
    .map((b) => b.code);
};

assert.deepEqual(bookMatches("aathiyagamam"), ["GEN"]); // Tamil name in Tanglish
assert.deepEqual(bookMatches("athiyagamam"), ["GEN"]);
assert.deepEqual(bookMatches("genesis"), ["GEN"]);
assert.deepEqual(bookMatches("gen"), ["GEN"]);
assert.deepEqual(bookMatches("yovan"), ["JHN"]);
assert.deepEqual(bookMatches("john"), ["JHN"]);
assert.deepEqual(bookMatches("sangeetham"), ["PSA"]);
assert.deepEqual(bookMatches("sankitham"), ["PSA"]);

console.log("Tamil / Tanglish song, verse and book search checks passed.");
