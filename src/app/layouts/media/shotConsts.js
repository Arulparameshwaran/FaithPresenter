/**
 * Shared constants and helpers for the Shot Editor tabs. Pure functions and
 * data only — component primitives live in shotUi.jsx.
 */

export const FONT_FAMILIES = [
  { label: "Tamil – Sans", value: '"Noto Sans Tamil","Noto Serif Tamil","Latha","Nirmala UI",sans-serif' },
  { label: "Tamil – Serif", value: '"Noto Serif Tamil","Noto Sans Tamil","Latha","Nirmala UI",serif' },
  { label: "English – Sans", value: '"Noto Sans","Segoe UI",Arial,sans-serif' },
  { label: "English – Serif", value: 'Georgia,"Times New Roman",serif' },
  { label: "Monospace", value: 'Consolas,"Courier New",monospace' },
];

export const CLOCK_TYPES = new Set(["audio", "video"]);

export const GEO_TYPES = new Set(["image", "video", "text", "camera", "crowd", "ppt"]);
export const LOOK_TYPES = new Set(["image", "video", "camera", "crowd", "ppt"]);
export const AUDIO_TYPES = new Set(["audio", "video", "camera", "mic"]);

export const LOOK_DEFAULTS = {
  brightness: 1,
  contrast: 1,
  saturate: 1,
  hue: 0,
  grayscale: 0,
  sepia: 0,
  invert: 0,
  bgColor: "",
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
  blur: 0,
  sharpen: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
  radius: 0,
  vignette: 0,
  shadow: false,
  shadowBlur: 16,
  shadowDX: 0,
  shadowDY: 8,
  shadowColor: "rgba(0,0,0,0.6)",
  borderWidth: 0,
  borderColor: "",
  chromaKey: null,
};

// ---- Text style presets (renderer-local, persisted in localStorage) ----
const PRESET_KEY = "faithPresenter.textStylePresets";
export const TEXT_STYLE_FIELDS = [
  "fontFamily", "fontSize", "color", "titleColor", "align", "valign",
  "bold", "italic", "outline", "outlineSize", "outlineColor",
  "shadow", "shadowOffset", "shadowBlur",
  "textOpacity", "lineHeight", "letterSpacing", "wrap", "autoFit",
  "lrcDimOpacity", "scrollSpeed",
];

export function loadPresets() {
  try {
    return JSON.parse(localStorage.getItem(PRESET_KEY)) || {};
  } catch {
    return {};
  }
}

export function storePresets(presets) {
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(presets));
  } catch {
    /* storage full/blocked — presets just won't persist */
  }
}

// Collapsed-state for property sections, shared across all Section instances
// and persisted — a single module-level map so toggles don't clobber each
// other when several sections write back their own snapshot.
const SECTIONS_KEY = "fp-shotprops-sections";
export const sectionOpen = (() => {
  try {
    return JSON.parse(localStorage.getItem(SECTIONS_KEY)) || {};
  } catch {
    return {};
  }
})();

export function persistSectionOpen() {
  try {
    localStorage.setItem(SECTIONS_KEY, JSON.stringify(sectionOpen));
  } catch {
    /* storage blocked */
  }
}

export const fmt = (s) => {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

/**
 * Channel-strip id used by MediaEngine for this shot's audio in `comp`.
 * Camera shots route their selected audio input on a ":audio" suffix so it
 * never collides with a hypothetical element channel on the same layer.
 */
export function chanIdFor(comp, layerId, shotType) {
  return shotType === "camera"
    ? `L:${comp}:${layerId}:audio`
    : `L:${comp}:${layerId}`;
}

export function volumeToDb(v) {
  const n = Number(v) || 0;
  if (n <= 0) return "-∞ dB";
  return `${Math.round(20 * Math.log10(n))} dB`;
}
