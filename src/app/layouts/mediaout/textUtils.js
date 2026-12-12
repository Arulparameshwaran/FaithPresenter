import { TAMIL_FONT_TAIL } from "../../../shared/fonts";

/** Parse LRC content into sorted cues [{ t: seconds, text }]. */
export function parseLrc(raw) {
  if (!raw) return [];
  const cues = [];
  for (const line of String(raw).split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (tags.length === 0) continue;
    const text = line.replace(/\[\d{1,2}:\d{1,2}(?:[.:]\d{1,3})?\]/g, "").trim();
    for (const m of tags) {
      const t = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (m[3] ? parseInt(m[3].padEnd(3, "0"), 10) / 1000 : 0);
      cues.push({ t, text });
    }
  }
  cues.sort((a, b) => a.t - b.t);
  return cues;
}

/** Index of the cue active at `time` (-1 before the first cue). */
export function cueIndexAt(cues, time) {
  let idx = -1;
  for (let i = 0; i < cues.length; i++) {
    if (cues[i].t <= time) idx = i;
    else break;
  }
  return idx;
}

/** Build a text-shadow string that outlines glyphs (works where -webkit-text-stroke thins fills). */
export function outlineShadow(size = 2, color = "rgba(0,0,0,0.9)") {
  const s = Math.max(1, size);
  const parts = [];
  for (let dx = -s; dx <= s; dx++) {
    for (let dy = -s; dy <= s; dy++) {
      if (dx === 0 && dy === 0) continue;
      if (Math.abs(dx) + Math.abs(dy) > s + 1) continue;
      parts.push(`${dx}px ${dy}px 0 ${color}`);
    }
  }
  return parts.join(", ");
}

export function textFontStack(fontFamily) {
  return `${fontFamily || "sans-serif"},${TAMIL_FONT_TAIL}`;
}
