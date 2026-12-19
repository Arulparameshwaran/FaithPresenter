import assert from "node:assert/strict";
import { fold, searchSongs, findMatch } from "../src/shared/tamil.js";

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

// Spelling variants and native Kolam (Tamil) input hit the same sound key.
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

console.log("Tamil / Tanglish song search checks passed.");
