/**
 * Media/stage store — second source of truth alongside PresenterStore.
 *
 * Four compositions:
 *   preview       — draft for localLive (the operator edits)
 *   streamPreview — independent draft for streamLive
 *   localLive     — the program output shown on physical displays
 *   streamLive    — the independent program output captured for streaming
 *
 * "Take" copies the output's OWN draft -> that live output (optionally
 * crossfaded by the renderer): preview -> localLive, streamPreview ->
 * streamLive. The two draft/live pairs never share layers or clocks.
 *
 * Model: a LAYER is a persistent track (name, type, position, visibility).
 * Each layer owns multiple SHOTS — content variants (a different image,
 * video, lyric block, song, camera...). Exactly one shot per layer is
 * active; the preview composes every layer's active shot.
 *
 * layer:  { id, type, name, visible, locked, opacity, x, y, w, h,
 *           shots: [shot], activeShot }
 * shot:   { id, name, playback: {playing,time,duration,loop}, volume, muted,
 *           ...type-specific fields (media, fit, text/lrc/style, deviceId...) }
 *
 * All coordinates are % of the 1920x1080 stage.
 */

let seq = 0;
export const uid = () => `L${Date.now().toString(36)}${(seq++).toString(36)}`;

const freshPlayback = () => ({ playing: false, time: 0, duration: 0, loop: false });

/** Keys that belong to the layer track itself (everything else lives in shots). */
const LAYER_META_KEYS = new Set([
  "id", "type", "name", "visible", "locked", "opacity", "previewOff",
  "x", "y", "w", "h", "shots", "activeShot",
]);

const GEOM_DEFAULTS = {
  image: { x: 0, y: 0, w: 100, h: 100 },
  video: { x: 0, y: 0, w: 100, h: 100 },
  camera: { x: 0, y: 0, w: 100, h: 100 },
  text: { x: 8, y: 30, w: 84, h: 40 },
  audio: { x: 0, y: 0, w: 100, h: 100 },
  mic: { x: 0, y: 0, w: 100, h: 100 },
  crowd: { x: 0, y: 0, w: 100, h: 100 },
  ppt: { x: 0, y: 0, w: 100, h: 100 },
};

// OBS/Wirecast-style per-shot "look": color grade + crop + backdrop + frame
// effects. Rendered as CSS filter / clip-path / transform / background in
// StageLayer (all GPU-composited). chromaKey stays null until enabled — the
// WebGL keyer only mounts then.
const MEDIA_LOOK = {
  brightness: 1, // 0..2 multiplier
  contrast: 1, // 0..2
  saturate: 1, // 0..3
  hue: 0, // degrees 0..360
  grayscale: 0, // 0..1
  sepia: 0, // 0..1
  invert: 0, // 0..1
  bgColor: "", // empty = transparent stage behind the media
  cropTop: 0, // % of the shot box, 0..49
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
  blur: 0, // px — CSS blur(), GPU-composited
  sharpen: 0, // 0..1 — WebGL unsharp mask (mounts the shader path)
  rotate: 0, // degrees -180..180
  flipH: false, // mirror horizontally
  flipV: false, // mirror vertically
  radius: 0, // corner rounding % of the shot box
  vignette: 0, // 0..1 edge darkening overlay
  shadow: false, // drop-shadow (follows transparency — good for logos)
  shadowBlur: 16, // px
  shadowDX: 0, // px offset
  shadowDY: 8, // px offset
  shadowColor: "rgba(0,0,0,0.6)",
  borderWidth: 0, // px frame on the 1920x1080 stage
  borderColor: "",
  chromaKey: null, // {enabled,color,tolerance,softness,spill} -> WebGL keyer
};

// Wirecast-style per-source audio controls. Present on EVERY shot (harmless
// on silent types) so the mixer/inspector can read them uniformly; only
// audio-capable types (audio/video/camera/mic) actually route sound.
const AUDIO_DEFAULTS = {
  pan: 0, // -1 (L) .. 0 (C) .. 1 (R)
  channelMode: "stereo", // stereo | left | right | mono
  monitor: true, // include in local monitoring mix — never affects program
  mixMinus: false, // exclude from local monitoring only (anti-feedback)
};

const SHOT_DEFAULTS = {
  image: { fit: "cover", media: null, ...MEDIA_LOOK },
  video: { fit: "contain", media: null, playbackRate: 1, onEnd: "hold", ...MEDIA_LOOK, ...AUDIO_DEFAULTS },
  audio: { media: null, playbackRate: 1, onEnd: "hold", ...AUDIO_DEFAULTS },
  camera: {
    fit: "cover",
    deviceId: null,
    facingMode: "user",
    resolution: "auto", // auto | 1080p | 720p | 480p
    frameRate: "auto", // auto | 24 | 30 | 60
    mirror: false, // self-view horizontal mirror (composes with flipH)
    audioDeviceId: null, // null = no camera audio | "default" | deviceId
    ...MEDIA_LOOK,
    ...AUDIO_DEFAULTS,
  },
  mic: {
    deviceId: null,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: false,
    ...AUDIO_DEFAULTS,
  },
  text: {
    mode: "plain", // plain | lrc | scroll
    scrollSpeed: 160, // ticker px/sec on the 1920x1080 stage
    text: "",
    title: "",
    lrc: "",
    clockLayerId: null,
    fontFamily: '"Noto Sans Tamil","Noto Serif Tamil","Latha","Nirmala UI",sans-serif',
    fontSize: 64,
    color: "#ffffff",
    titleColor: "", // empty = same as color
    align: "center",
    valign: "middle", // top | middle | bottom
    bold: true,
    italic: false,
    outline: true,
    outlineSize: 2,
    outlineColor: "rgba(0,0,0,0.92)",
    shadow: true,
    shadowOffset: 4,
    shadowBlur: 18,
    textOpacity: 1, // glyph opacity 0..1 (box background unaffected)
    lineHeight: 1.3,
    letterSpacing: 0, // px
    wrap: true,
    autoFit: true, // shrink fontSize until the text fits the layer box
    boxBg: false,
    boxColor: "rgba(0,0,0,0.55)",
    lrcDimOpacity: 0.45, // prev/next LRC line dimming
  },
  crowd: {
    // One centered pair of hands clapping on the beat. handsOpen/handsClap
    // are optional {path,name} image overrides (transparent PNG) for the
    // two poses — null falls back to the bundled emoji artwork.
    handsOpen: null,
    handsClap: null,
    bgFrom: "#2b4574", // stage gradient top
    bgTo: "#0a0d1a", // stage gradient bottom
    beatSync: "manual", // manual = fixed claps/sec | auto = follow detected music beats
    clapsPerSec: 2, // fixed clap rate (beatSync "manual") — crowds keep ~2/sec
    autoBg: true, // dim to a background wash while lyrics/text shots are on air
    ...MEDIA_LOOK,
  },
  ppt: {
    // PowerPoint deck (.pptx/.pptm) rendered slide-by-slide via @meshesha/pptxjs.
    // slideIndex is 0-based; slideCount is reported back by the renderer once
    // parsed so the control UI can show "n / total".
    media: null, // {path,name}
    slideIndex: 0,
    slideCount: 0,
    ...MEDIA_LOOK,
  },
};

const LAYER_NAMES = {
  image: "Image",
  video: "Video",
  text: "Lyrics",
  audio: "Audio",
  camera: "Camera",
  mic: "Microphone",
  crowd: "Crowd",
  ppt: "Presentation",
};

/** Shot types that render a positioned box on the stage. */
const GEO_SHOT_TYPES = new Set(["image", "video", "text", "camera", "crowd", "ppt"]);

export const MEDIA_COMPS = ["preview", "streamPreview", "localLive", "streamLive"];
export const LIVE_COMPS = ["localLive", "streamLive"];
export const DRAFT_COMPS = ["preview", "streamPreview"];
export const isLiveComp = (comp) => LIVE_COMPS.includes(comp);
export const isDraftComp = (comp) => DRAFT_COMPS.includes(comp);
/** The draft composition that feeds each live output on Take. */
export const DRAFT_FOR_LIVE = { localLive: "preview", streamLive: "streamPreview" };
export const draftForLive = (comp) => DRAFT_FOR_LIVE[comp] || "preview";

function splitInit(init) {
  const meta = {};
  const shot = {};
  for (const [k, v] of Object.entries(init || {})) {
    (LAYER_META_KEYS.has(k) ? meta : shot)[k] = v;
  }
  return { meta, shot };
}

function makeShot(type, init = {}, fallbackName = "") {
  const effType = init.type || type;
  const shot = {
    id: uid(),
    type,
    name: "Shot 1",
    playback: freshPlayback(),
    volume: 1,
    muted: false,
    ...AUDIO_DEFAULTS,
    ...(SHOT_DEFAULTS[type] || {}),
    ...init,
  };
  shot.playback = { ...freshPlayback(), ...(init.playback || {}) };
  shot.type = effType;
  shot.name = shot.name || init.media?.name || fallbackName || "Shot 1";
  return shot;
}

export function createLayer(type, init = {}) {
  const { meta, shot: shotInit } = splitInit(init);
  const shot = makeShot(type, shotInit, meta.name);
  // Every visual shot owns its position/size — seed geom from the type
  // defaults (or an explicit init.geom) so nothing depends on layer x/y/w/h.
  if (GEO_SHOT_TYPES.has(shot.type) && !shot.geom) {
    shot.geom = { ...(GEOM_DEFAULTS[shot.type] || { x: 0, y: 0, w: 100, h: 100 }) };
  }
  return {
    id: uid(),
    type,
    name: LAYER_NAMES[type] || "Layer",
    visible: true,
    locked: false,
    opacity: 1,
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    ...(GEOM_DEFAULTS[type] || {}),
    ...meta,
    shots: [shot],
    activeShot: shot.id,
  };
}

function normalizeShot(shot, layerType) {
  const effType = shot.type || layerType;
  const merged = {
    volume: 1,
    muted: false,
    ...AUDIO_DEFAULTS,
    ...(SHOT_DEFAULTS[effType] || {}),
    ...shot,
    id: shot.id || uid(),
    type: shot.type || layerType,
    name: shot.name || "Shot",
  };
  merged.playback = { ...freshPlayback(), ...(shot.playback || {}) };
  return merged;
}

/**
 * Upgrade a legacy flat layer (content fields on the layer itself) or a
 * partial layer into the shots model. Idempotent.
 */
function normalizeLayer(layer) {
  const type = layer.type || "image";
  let shots;
  if (Array.isArray(layer.shots)) {
    // shots model (possibly EMPTY — a layer with no shots is valid)
    shots = layer.shots.map((s) => normalizeShot(s, type));
  } else {
    // legacy: everything that isn't layer-meta becomes the first shot
    const shot = {};
    for (const [k, v] of Object.entries(layer)) {
      if (!LAYER_META_KEYS.has(k)) shot[k] = v;
    }
    shots = [normalizeShot(shot, type)];
  }
  const meta = {};
  for (const [k, v] of Object.entries(layer)) {
    if (LAYER_META_KEYS.has(k) && k !== "shots" && k !== "activeShot" && k !== "previewOff") meta[k] = v;
  }
  const activeShot = shots.some((s) => s.id === layer.activeShot)
    ? layer.activeShot
    : shots[0]?.id || null;
  // Backfill per-shot geometry from the legacy layer-level box so existing
  // compositions keep their placement now that shots own their geometry.
  for (const s of shots) {
    if (GEO_SHOT_TYPES.has(s.type) && !s.geom) {
      s.geom = { x: layer.x ?? 0, y: layer.y ?? 0, w: layer.w ?? 100, h: layer.h ?? 100 };
    }
  }
  return {
    id: layer.id || uid(),
    type,
    name: layer.name || LAYER_NAMES[type] || "Layer",
    visible: layer.visible !== false,
    locked: !!layer.locked,
    previewOff: !!layer.previewOff,
    opacity: layer.opacity ?? 1,
    x: layer.x ?? 0,
    y: layer.y ?? 0,
    w: layer.w ?? 100,
    h: layer.h ?? 100,
    shots,
    activeShot,
    ...meta,
  };
}

/** Resolve a layer to the flat shape renderers/engine consume. */
export function flatLayer(layer) {
  if (!layer) return null;
  const shot =
    layer.shots?.find((s) => s.id === layer.activeShot) || layer.shots?.[0] || {};
  const meta = { ...layer };
  delete meta.shots;
  delete meta.activeShot;
  return { ...meta, ...shot, id: layer.id, trackName: layer.name };
}

export function activeShot(layer) {
  return layer?.shots?.find((s) => s.id === layer.activeShot) || layer?.shots?.[0] || null;
}

/** Strip runtime playback before persisting. */
export function serializeLayers(layers) {
  return (layers || []).map((l) => ({
    ...l,
    shots: (l.shots || []).map((s) => ({ ...s, playback: freshPlayback() })),
  }));
}

export function reviveLayer(layer) {
  return normalizeLayer(layer);
}

/**
 * Keep auto-numbered layer names in sync with stack position: "Layer N" where
 * N counts from the TOP (top = 1). Custom (non "Layer N") names are untouched.
 * Array order is bottom -> top, so position-from-top = length - index.
 */
function renumberStack(layers) {
  return layers.map((l, i) => {
    if (!/^Layer \d+$/.test(l.name || "")) return l;
    const n = layers.length - i;
    return l.name === `Layer ${n}` ? l : { ...l, name: `Layer ${n}` };
  });
}

/**
 * Keep auto-numbered shot names in sync with position inside their layer:
 * "Shot N" where N is the 1-based index in the shots array. Custom names
 * (media file names, user renames, "... copy") are untouched. Same idea as
 * renumberStack, but scoped to one layer's shot list.
 */
function renumberShots(layer) {
  return {
    ...layer,
    shots: (layer.shots || []).map((s, i) =>
      /^Shot \d+$/.test(s.name || "") && s.name !== `Shot ${i + 1}`
        ? { ...s, name: `Shot ${i + 1}` }
        : s
    ),
  };
}

/**
 * A layer track with NO shots yet — the operator adds shots via the band's
 * "+ Shot" button. type "audio" is invisible on stage (no picture) until the
 * first shot gives it real content.
 */
function createEmptyLayer(name) {
  return {
    id: uid(),
    type: "audio",
    name: name || "Layer",
    visible: true,
    locked: false,
    opacity: 1,
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    shots: [],
    activeShot: null,
  };
}

/**
 * First-run deck: four empty layer tracks. Array order is bottom -> top, and
 * layer names number from the TOP of the stack (top = "Layer 1"), matching
 * the deck badges, so "Layer 1"/"L1" always agree.
 */
function defaultLayers() {
  return [4, 3, 2, 1].map((n) => createEmptyLayer(`Layer ${n}`));
}

const DEFAULT_TRANSITION = { type: "cut", durationMs: 600 }; // cut | fade | slide-* | wipe-*

export class MediaStore {
  constructor(saved) {
    const s = saved || {};
    // Fresh start every launch: all compositions boot as the default
    // 4-track empty deck (no shots). Layers/shots are still persisted
    // during the session but never restored on restart.
    const seedComp = () => defaultLayers();
    this.state = {
      preview: {
        layers: seedComp(),
        takeSeq: 0,
      },
      streamPreview: {
        layers: seedComp(),
        takeSeq: 0,
      },
      localLive: {
        layers: seedComp(),
        takeSeq: 0,
      },
      streamLive: {
        layers: seedComp(),
        takeSeq: 0,
      },
      // Independent program-source flags: local displays and the stream
      // capture window can each show media or fall back to the bible
      // program without affecting the other output.
      programs: { localLive: false, streamLive: false },
      // Which live program the physical display screens show:
      // "localLive" | "streamLive" | "selected" (follow liveTarget — the
      // output the operator is currently editing in the media workspace).
      displayProgram: ["localLive", "streamLive", "selected"].includes(s.displayProgram)
        ? s.displayProgram
        : "localLive",
      // The live output selected in the media workspace's output bar —
      // what "selected" displayProgram follows and what TAKE/transport
      // target by default.
      liveTarget: s.liveTarget === "streamLive" ? "streamLive" : "localLive",
      transition: { ...DEFAULT_TRANSITION, ...(s.transition || {}) },
      // Session-only output controls — deliberately NOT restored from
      // `saved` and never persisted: which live outputs are enabled in the
      // workspace this session, and whether streamLive mirrors localLive
      // ("local") instead of running its own streamPreview -> streamLive
      // pipeline. Both outputs are enabled with independent decks on boot.
      outputs: { localLive: true, streamLive: true },
      streamSource: "own", // "own" | "local"
      windows: { preview: false, localLive: false, streamLive: false },
      mediaBase: "",
      mediaToken: "",
    };
    this.listeners = new Set();
  }

  getState() {
    return this.state;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn(this.state);
  }

  // ---------- layer track operations ----------

  addLayer(compName, type, init = {}) {
    const comp = this.state[compName];
    if (!comp) return;
    const layer = createLayer(type, init);
    this.state = {
      ...this.state,
      // new tracks start at the BOTTOM of the stack (index 0)
      [compName]: { ...comp, layers: renumberStack([layer, ...comp.layers]) },
    };
    this.emit();
    return { layerId: layer.id, shotId: layer.activeShot };
  }

  /**
   * Add an empty layer track (no shots). index null/undefined appends at the
   * BOTTOM of the stack (array index 0); a number inserts at that array
   * position (0 = bottom, layers.length = top), clamped to range.
   */
  addEmptyLayer(compName, name, index = null) {
    const comp = this.state[compName];
    if (!comp) return;
    const layer = createEmptyLayer(name);
    const layers = [...comp.layers];
    const at =
      index == null ? 0 : Math.max(0, Math.min(layers.length, index));
    layers.splice(at, 0, layer);
    this.state = {
      ...this.state,
      [compName]: { ...comp, layers: renumberStack(layers) },
    };
    this.emit();
    return { layerId: layer.id };
  }

  /** Patch layer-meta fields; shot fields are routed into the active shot. */
  updateLayer(compName, id, patch) {
    const comp = this.state[compName];
    if (!comp) return;
    const metaPatch = {};
    const shotPatch = {};
    for (const [k, v] of Object.entries(patch || {})) {
      (LAYER_META_KEYS.has(k) ? metaPatch : shotPatch)[k] = v;
    }
    const layers = comp.layers.map((l) => {
      if (l.id !== id) return l;
      let next = { ...l, ...metaPatch };
      if (Object.keys(shotPatch).length > 0) {
        next = {
          ...next,
          shots: next.shots.map((s) => {
            if (s.id !== next.activeShot) return s;
            const merged = { ...s, ...shotPatch };
            if (shotPatch.playback) {
              merged.playback = { ...s.playback, ...shotPatch.playback };
            }
            return merged;
          }),
        };
      }
      return next;
    });
    this.state = { ...this.state, [compName]: { ...comp, layers } };
    this.emit();
  }

  removeLayer(compName, id) {
    const comp = this.state[compName];
    if (!comp) return;
    this.state = {
      ...this.state,
      [compName]: {
        ...comp,
        layers: renumberStack(comp.layers.filter((l) => l.id !== id)),
      },
    };
    this.emit();
  }

  duplicateLayer(compName, id) {
    const comp = this.state[compName];
    if (!comp) return;
    const idx = comp.layers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    const src = comp.layers[idx];
    const copy = structuredClone(src);
    copy.id = uid();
    copy.name = `${copy.name || copy.type} copy`;
    // Preserve WHICH shot was active (by position), then give every shot a
    // fresh id — the clone must not share shot ids with the original.
    const activeIdx = Math.max(
      0,
      src.shots.findIndex((s) => s.id === src.activeShot)
    );
    for (const s of copy.shots) s.id = uid();
    copy.activeShot = copy.shots[activeIdx]?.id || copy.shots[0]?.id || null;
    copy.shots.forEach((s, i) => {
      s.playback = { ...freshPlayback(), loop: !!src.shots[i]?.playback?.loop };
    });
    const layers = [...comp.layers];
    layers.splice(idx + 1, 0, copy);
    this.state = {
      ...this.state,
      [compName]: { ...comp, layers: renumberStack(layers) },
    };
    this.emit();
    return copy.id;
  }

  /** dir: +1 = forward (toward top of stack), -1 = backward */
  moveLayer(compName, id, dir) {
    const comp = this.state[compName];
    if (!comp) return;
    const idx = comp.layers.findIndex((l) => l.id === id);
    const to = idx + dir;
    if (idx < 0 || to < 0 || to >= comp.layers.length) return;
    const layers = [...comp.layers];
    [layers[idx], layers[to]] = [layers[to], layers[idx]];
    this.state = {
      ...this.state,
      [compName]: { ...comp, layers: renumberStack(layers) },
    };
    this.emit();
  }

  // ---------- shot operations ----------

  findLayer(compName, layerId) {
    return this.state[compName]?.layers?.find((l) => l.id === layerId);
  }

  mapLayer(compName, layerId, fn) {
    const comp = this.state[compName];
    if (!comp) return;
    const layers = comp.layers.map((l) => (l.id === layerId ? fn(l) : l));
    this.state = { ...this.state, [compName]: { ...comp, layers } };
    this.emit();
  }

  /** Patch fields on a specific shot (active or not). */
  updateShot(compName, layerId, shotId, patch) {
    this.mapLayer(compName, layerId, (l) => ({
      ...l,
      shots: l.shots.map((s) => {
        if (s.id !== shotId) return s;
        const merged = { ...s, ...patch };
        if (patch.playback) merged.playback = { ...s.playback, ...patch.playback };
        return merged;
      }),
    }));
  }

  /** Make a shot the single active shot of its layer; clicking a shot also
   *  restores a layer that was removed from the screen (previewOff) — but
   *  only in a draft preview (local or stream). On live, selecting a chip
   *  must never silently put a cleared/hidden layer back on air. */
  selectShot(compName, layerId, shotId) {
    this.mapLayer(compName, layerId, (l) =>
      l.shots.some((s) => s.id === shotId)
        ? {
            ...l,
            activeShot: shotId,
            ...(isDraftComp(compName) ? { previewOff: false } : {}),
          }
        : l
    );
  }

  /**
   * Add a shot of the given type (shots in one layer may be mixed types).
   * Becomes the layer's active shot. init may carry type-specific fields.
   */
  addShot(compName, layerId, init = {}) {
    const { type, ...rest } = init;
    let newId = null;
    this.mapLayer(compName, layerId, (l) => {
      const shot = makeShot(type || l.type, rest, l.name);
      // Seed the new shot's box from the active shot's geom (or the layer's
      // legacy box) so it appears where the layer currently shows content.
      // Decks are the exception: a presentation is meant to fill the screen.
      if (GEO_SHOT_TYPES.has(shot.type) && !shot.geom) {
        const base =
          shot.type === "ppt"
            ? { x: 0, y: 0, w: 100, h: 100 }
            : l.shots.find((s) => s.id === l.activeShot)?.geom || l;
        shot.geom = {
          x: base?.x ?? 0,
          y: base?.y ?? 0,
          w: base?.w ?? 100,
          h: base?.h ?? 100,
        };
      }
      newId = shot.id;
      return renumberShots({
        ...l,
        shots: [...l.shots, shot],
        activeShot: shot.id,
        previewOff: false, // a freshly added shot is meant to be seen
      });
    });
    return newId;
  }

  duplicateShot(compName, layerId, shotId) {
    let newId = null;
    this.mapLayer(compName, layerId, (l) => {
      const idx = l.shots.findIndex((s) => s.id === shotId);
      if (idx < 0) return l;
      const copy = structuredClone(l.shots[idx]);
      copy.id = uid();
      copy.name = `${copy.name || "Shot"} copy`;
      copy.playback = {
        ...freshPlayback(),
        loop: !!l.shots.find((x) => x.id === shotId)?.playback?.loop,
      };
      // Give the copy its own geometry box (snapshot of the effective box)
      // so it no longer shares position with the original — moving or
      // resizing one afterwards won't drag the other along.
      if (GEO_SHOT_TYPES.has(copy.type) && !copy.geom) {
        const base = l.shots.find((s) => s.id === l.activeShot)?.geom || l;
        copy.geom = {
          x: base?.x ?? 0,
          y: base?.y ?? 0,
          w: base?.w ?? 100,
          h: base?.h ?? 100,
        };
      }
      newId = copy.id;
      const shots = [...l.shots];
      shots.splice(idx + 1, 0, copy);
      return renumberShots({ ...l, shots });
    });
    return newId;
  }

  removeShot(compName, layerId, shotId) {
    this.mapLayer(compName, layerId, (l) => {
      const shots = l.shots.filter((s) => s.id !== shotId);
      let activeShot = l.activeShot;
      if (activeShot === shotId) {
        const idx = Math.min(
          l.shots.findIndex((s) => s.id === shotId),
          shots.length - 1
        );
        activeShot = shots[Math.max(0, idx)]?.id || null;
      }
      return renumberShots({ ...l, shots, activeShot });
    });
  }

  /**
   * Move a shot within its layer's shot list, or into another layer.
   * toIndex is the insertion boundary in the TARGET layer's shots array in
   * original-array coordinates; for same-layer moves the store adjusts for
   * the removed shot. Shot order is cosmetic (one shot is active per layer)
   * but drives the deck's chip order.
   */
  moveShot(compName, srcLayerId, shotId, dstLayerId, toIndex) {
    const comp = this.state[compName];
    if (!comp) return;
    const src = comp.layers.find((l) => l.id === srcLayerId);
    const shot = src?.shots.find((s) => s.id === shotId);
    if (!src || !shot) return;
    const dst = comp.layers.find((l) => l.id === (dstLayerId || srcLayerId)) || src;
    const same = src.id === dst.id;
    const layers = comp.layers.map((l) => {
      if (same) {
        if (l.id !== src.id) return l;
        const fromIdx = l.shots.findIndex((s) => s.id === shotId);
        const shots = l.shots.filter((s) => s.id !== shotId);
        // toIndex counted the dragged shot itself when it sat before the slot
        let idx = toIndex ?? shots.length;
        if (idx > fromIdx) idx -= 1;
        idx = Math.max(0, Math.min(idx, shots.length));
        shots.splice(idx, 0, shot);
        return renumberShots({ ...l, shots });
      }
      if (l.id === src.id) {
        const fromIdx = l.shots.findIndex((s) => s.id === shotId);
        const shots = l.shots.filter((s) => s.id !== shotId);
        const activeShot =
          l.activeShot === shotId
            ? shots[Math.min(fromIdx, shots.length - 1)]?.id || null
            : l.activeShot;
        return renumberShots({ ...l, shots, activeShot });
      }
      if (l.id === dst.id) {
        const shots = [...l.shots];
        const idx = Math.max(0, Math.min(toIndex ?? shots.length, shots.length));
        shots.splice(idx, 0, shot);
        return renumberShots({
          ...l,
          shots,
          // an empty layer adopts the incoming shot as active
          activeShot: l.activeShot || shot.id,
        });
      }
      return l;
    });
    this.state = { ...this.state, [compName]: { ...comp, layers } };
    this.emit();
  }

  // ---------- composition operations ----------

  /**
   * Copy the output's OWN draft -> one live output: preview -> localLive,
   * streamPreview -> streamLive. The two pairs are fully independent:
   * taking to one never mutates the other's draft, layers, clocks, takeSeq,
   * or program-source flag.
   */
  take(compName = "localLive") {
    if (!isLiveComp(compName)) return;
    const mirror = this.streamMirrorsLocal();
    // Mirror mode: streamLive has no deck of its own — a take aimed at it
    // is really a take to localLive, which then mirrors onto streamLive.
    if (compName === "streamLive" && mirror) compName = "localLive";
    const preview = this.state[draftForLive(compName)];
    const target = this.state[compName];
    // Media continuity: preview and each live output run SEPARATE playback
    // clocks, and the preview copy of a file usually sits paused at time 0.
    // If take() cloned that clock blindly, every take (including AutoLive
    // shot switches) would snap a running program video back to the start.
    // So when the incoming shot is the SAME media already on this output,
    // keep its time/playing — the program element flows through untouched.
    const liveById = new Map((target.layers || []).map((l) => [l.id, l]));
    const liveByMedia = new Map();
    for (const l of target.layers || []) {
      const s = activeShot(l);
      if (s?.media?.path && (s.type === "video" || s.type === "audio")) {
        const k = `${s.type}:${s.media.path}`;
        if (!liveByMedia.has(k)) liveByMedia.set(k, s.playback || {});
      }
    }
    const keepPlayback = (layer, shot) => {
      if (
        !shot ||
        (shot.type !== "video" && shot.type !== "audio") ||
        !shot.media?.path
      ) {
        return null;
      }
      const oldLayer = liveById.get(layer.id);
      const oldShot = oldLayer ? activeShot(oldLayer) : null;
      if (
        oldShot &&
        oldShot.type === shot.type &&
        oldShot.media?.path === shot.media.path
      ) {
        return oldShot.playback || null;
      }
      // Fallback: same file on a differently-identified live layer.
      return liveByMedia.get(`${shot.type}:${shot.media.path}`) || null;
    };
    // Taking to air starts playback: active video/audio shots with a file
    // begin playing on the target output (from their current position — for
    // unchanged media that is the position it was already at). Preview stays
    // manual — it only plays when the operator presses play.
    const layers = structuredClone(preview.layers).map((l) => {
      const shot = activeShot(l);
      const keep = shot ? keepPlayback(l, shot) : null;
      let shots = l.shots;
      if (keep && shot) {
        shots = shots.map((s) =>
          s.id === shot.id
            ? {
                ...s,
                playback: {
                  ...s.playback,
                  time: keep.time ?? s.playback.time,
                  playing: keep.playing ?? s.playback.playing,
                },
              }
            : s
        );
      }
      const active = shots.find((s) => s.id === l.activeShot);
      if (
        active &&
        (active.type === "video" || active.type === "audio") &&
        active.media?.path &&
        !active.playback?.playing
      ) {
        shots = shots.map((s) =>
          s.id === active.id
            ? { ...s, playback: { ...s.playback, playing: true } }
            : s
        );
      }
      return { ...l, shots };
    });
    // Taking visual content to air also switches that output's program
    // source to media — otherwise the taken layers sit invisible behind
    // the bible program and the operator sees verses on the screens.
    // Empty decks (no visual shots) leave the program source untouched.
    const hasVisual = layers.some((l) => {
      if (l.visible === false || l.previewOff) return false;
      const t = activeShot(l)?.type || l.type;
      return ["image", "video", "text", "camera", "crowd", "ppt"].includes(t);
    });
    const next = {
      ...this.state,
      [compName]: {
        ...target,
        layers,
        takeSeq: target.takeSeq + 1,
      },
      ...(hasVisual
        ? { programs: { ...this.state.programs, [compName]: true } }
        : {}),
    };
    if (compName === "localLive" && mirror) {
      // Mirror mode: streamLive carries exactly what localLive now shows —
      // same layers snapshot, its own takeSeq for the transition, and the
      // same program-source flag.
      const streamTarget = this.state.streamLive;
      const programs = next.programs || this.state.programs;
      next.streamLive = {
        ...streamTarget,
        layers: structuredClone(layers),
        takeSeq: streamTarget.takeSeq + 1,
      };
      next.programs = { ...programs, streamLive: programs.localLive };
    }
    this.state = next;
    this.emit();
  }

  /**
   * Clear one live program output but KEEP everything: every layer is
   * flagged previewOff and its active shot paused, so that output goes
   * black and its program audio goes silent while all shots, positions and
   * play positions stay intact in the deck. previewOff (not visible:false)
   * is used on purpose — visible:false flips the output back to the bible
   * program (programOnAir checks visible), which looked like blinking.
   * selectShot no longer clears previewOff on live outputs, so clicking
   * chips can't resurrect cleared layers. The other live output is untouched.
   */
  clearLive(compName = "localLive") {
    if (!isLiveComp(compName)) return;
    // Mirror mode: both outputs are one program — clearing either clears both.
    const targets = this.streamMirrorsLocal() ? LIVE_COMPS : [compName];
    const next = { ...this.state };
    for (const c of targets) {
      const target = this.state[c];
      next[c] = {
        ...target,
        layers: target.layers.map((l) => ({
          ...l,
          previewOff: true,
          shots: l.shots.map((s) =>
            s.id === l.activeShot
              ? { ...s, playback: { ...s.playback, playing: false } }
              : s
          ),
        })),
        // no takeSeq bump — Clear must blank the output immediately,
        // not play the take transition over the outgoing layers
      };
    }
    this.state = next;
    this.emit();
  }

  /**
   * Switch one output between the media program and the bible program.
   * Accepts either setProgramActive("localLive", true) or the legacy
   * setProgramActive(true) form, which targets localLive only.
   */
  setProgramActive(program, active) {
    if (typeof program === "boolean") {
      active = program;
      program = "localLive";
    }
    if (!isLiveComp(program)) return;
    // Mirror mode: the stream shows exactly what local shows, including
    // the Verses/Media program-source choice.
    const flags = this.streamMirrorsLocal()
      ? { localLive: !!active, streamLive: !!active }
      : { [program]: !!active };
    this.state = {
      ...this.state,
      programs: { ...this.state.programs, ...flags },
    };
    this.emit();
  }

  /**
   * Route the physical display screens: "localLive" | "streamLive" show that
   * output; "selected" makes them follow `liveTarget` (the output being
   * edited in the media workspace).
   */
  setDisplayProgram(program) {
    if (!["localLive", "streamLive", "selected"].includes(program)) return;
    if (this.state.displayProgram === program) return;
    this.state = { ...this.state, displayProgram: program };
    this.emit();
  }

  /** Record which live output the workspace output selector is editing. */
  setLiveTarget(comp) {
    if (!isLiveComp(comp) || this.state.liveTarget === comp) return;
    this.state = { ...this.state, liveTarget: comp };
    this.emit();
  }

  /** True while streamLive mirrors localLive (streamSource "local"). */
  streamMirrorsLocal() {
    return this.state.streamSource === "local";
  }

  /**
   * Session toggle: show or hide one live output in the workspace. The
   * composition itself is untouched — a disabled output simply has no tab,
   * monitor or edit target until re-enabled. Disabling the output the
   * workspace is editing/displaying on moves liveTarget/displayProgram to
   * the other output (localLive preferred).
   */
  setOutputEnabled(comp, enabled) {
    if (!isLiveComp(comp)) return;
    const outputs = { ...this.state.outputs, [comp]: !!enabled };
    const next = { ...this.state, outputs };
    if (!enabled) {
      const other = comp === "localLive" ? "streamLive" : "localLive";
      if (next.liveTarget === comp) {
        next.liveTarget = outputs[other] ? other : comp;
      }
      if (next.displayProgram === comp) {
        next.displayProgram = outputs[other] ? other : "localLive";
      }
    }
    this.state = next;
    this.emit();
  }

  /**
   * Stream source for this session:
   *   "own"  — streamLive runs its independent streamPreview -> streamLive
   *            pipeline (two decks, two takes).
   *   "local"— streamLive mirrors localLive: takes, clears and the
   *            Verses/Media program flag are applied to both outputs, so
   *            the stream carries exactly what is on the local screens.
   * Switching to "local" adopts the current local program immediately.
   */
  setStreamSource(source) {
    if (source !== "own" && source !== "local") return;
    if (this.state.streamSource === source) return;
    const next = { ...this.state, streamSource: source };
    if (source === "local") {
      const local = this.state.localLive;
      next.streamLive = {
        ...this.state.streamLive,
        layers: structuredClone(local.layers),
        takeSeq: this.state.streamLive.takeSeq + 1,
      };
      next.programs = {
        ...this.state.programs,
        streamLive: this.state.programs.localLive,
      };
    }
    this.state = next;
    this.emit();
  }

  setTransition(patch) {
    this.state = {
      ...this.state,
      transition: { ...this.state.transition, ...patch },
    };
    this.emit();
  }

  /**
   * Replace compositions with a saved snapshot (display presets).
   * Layers are re-normalized; empty/missing comps fall back to the default
   * 4-track deck. Playback clocks are reset by normalizeShot.
   * Legacy presets with a single `live` composition seed BOTH live outputs
   * from it; `programActive` likewise switches both program-source flags.
   */
  restoreCompositions({
    preview,
    streamPreview,
    localLive,
    streamLive,
    live,
    programs,
    programActive,
  } = {}) {
    const revive = (layers) =>
      Array.isArray(layers) && layers.length
        ? renumberStack(layers.map(reviveLayer))
        : defaultLayers();
    const nextPrograms = { ...this.state.programs };
    if (programs && typeof programs === "object") {
      for (const comp of LIVE_COMPS) {
        if (typeof programs[comp] === "boolean") nextPrograms[comp] = programs[comp];
      }
    }
    if (typeof programActive === "boolean") {
      nextPrograms.localLive = programActive;
      nextPrograms.streamLive = programActive;
    }
    this.state = {
      ...this.state,
      preview: { ...this.state.preview, layers: revive(preview) },
      // Presets saved before streamPreview existed fall back to the local
      // draft so both outputs still get a sensible starting composition.
      streamPreview: {
        ...this.state.streamPreview,
        layers: revive(streamPreview ?? preview),
      },
      localLive: {
        ...this.state.localLive,
        layers: revive(localLive ?? live),
      },
      streamLive: {
        ...this.state.streamLive,
        layers: revive(streamLive ?? live),
      },
      programs: nextPrograms,
    };
    // Mirror mode: a restored preset must not leave streamLive showing a
    // stale independent deck — re-sync it from localLive.
    if (this.streamMirrorsLocal()) {
      this.state = {
        ...this.state,
        streamLive: {
          ...this.state.streamLive,
          layers: structuredClone(this.state.localLive.layers),
        },
        programs: {
          ...this.state.programs,
          streamLive: this.state.programs.localLive,
        },
      };
    }
    this.emit();
  }

  setWindowFlag(name, open) {
    this.state = {
      ...this.state,
      windows: { ...this.state.windows, [name]: !!open },
    };
    this.emit();
  }

  setMediaBase(base, token = "") {
    this.state = { ...this.state, mediaBase: base, mediaToken: token };
    this.emit();
  }

  /**
   * Clock reports from the media engine (the control window owns the real
   * playback clocks). Writes into each layer's ACTIVE shot.
   * updates: [{ comp, layerId, time, duration, ended }]
   */
  applyTimeUpdates(updates) {
    if (!Array.isArray(updates) || updates.length === 0) return;
    const byComp = Object.fromEntries(MEDIA_COMPS.map((c) => [c, new Map()]));
    for (const u of updates) {
      if (!u || !u.layerId) continue;
      byComp[u.comp]?.set(u.layerId, u);
    }
    let changed = false;
    const next = { ...this.state };
    for (const compName of MEDIA_COMPS) {
      const map = byComp[compName];
      if (map.size === 0) continue;
      const comp = this.state[compName];
      let compChanged = false;
      const layers = comp.layers.map((l) => {
        const u = map.get(l.id);
        if (!u) return l;
        compChanged = true;
        const active = l.shots.find((s) => s.id === l.activeShot);
        // "loop" end-behaviour (playback.loop OR onEnd "loop") never reports
        // ended; "remove" additionally hides the layer when the clip ends.
        const looping = !!(active?.playback?.loop || active?.onEnd === "loop");
        const ended = u.ended && !looping;
        return {
          ...l,
          previewOff:
            ended && active?.onEnd === "remove" ? true : l.previewOff,
          shots: l.shots.map((s) => {
            if (s.id !== l.activeShot) return s;
            const playing = ended ? false : s.playback.playing;
            return {
              ...s,
              playback: {
                ...s.playback,
                time: u.time,
                duration: u.duration || s.playback.duration,
                playing,
              },
            };
          }),
        };
      });
      if (compChanged) {
        next[compName] = { ...comp, layers };
        changed = true;
      }
    }
    if (!changed) return;
    this.state = next;
    this.emit();
  }
}
