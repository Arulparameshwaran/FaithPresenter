/**
 * Program audio buses — lives in the media control window only.
 *
 * The control window is the single audio authority for BOTH compositions:
 * every audio-capable layer is routed through one AudioContext graph
 * (per-layer gain -> scope master -> analyser).
 *
 * "live" scope:    master -> analyser -> destination  (heard + analysed)
 * "preview" scope: master -> analyser -> 0-gain -> destination
 *                  (silent, but the analyser stays inside the rendered
 *                   graph — an analyser with no path to destination is
 *                   never pulled by the audio thread and reports zeros)
 */

const SCOPES = ["live", "preview"];

let ctx = null;
const buses = new Map(); // scope -> { master, analyser }
const channels = new Map(); // "scope:id" -> GainNode

function busFor(scope) {
  ensureAudio();
  return buses.get(scope) || null;
}

export function ensureAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    for (const s of SCOPES) {
      const master = ctx.createGain();
      master.gain.value = 1;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      master.connect(analyser);
      if (s === "live") {
        analyser.connect(ctx.destination);
      } else {
        const mute = ctx.createGain();
        mute.gain.value = 0;
        analyser.connect(mute);
        mute.connect(ctx.destination);
      }
      buses.set(s, { master, analyser });
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function getAnalyser(scope = "live") {
  return busFor(scope)?.analyser || null;
}

export function getContext() {
  return ensureAudio();
}

export function audioState() {
  return ctx ? ctx.state : "none";
}

const chanKey = (id, scope) => `${scope}:${id}`;

/** Per-source gain node (0..1). Created lazily. */
export function channel(id, scope = "live") {
  const bus = busFor(scope);
  if (!bus) return null;
  const key = chanKey(id, scope);
  if (!channels.has(key)) {
    const g = bus.master.context.createGain();
    g.gain.value = 1;
    g.connect(bus.master);
    channels.set(key, g);
  }
  return channels.get(key);
}

export function setChannelGain(id, value, scope = "live") {
  const c = ensureAudio();
  const g = channels.get(chanKey(id, scope));
  if (!c || !g) return;
  const v = Math.max(0, Math.min(1, value));
  g.gain.setTargetAtTime(v, c.currentTime, 0.05);
}

/** Route a media element through a bus scope. Returns the source node or null. */
export function attachElement(el, chanId, scope = "live") {
  const c = ensureAudio();
  if (!c) return null;
  try {
    const src = c.createMediaElementSource(el);
    src.connect(channel(chanId, scope));
    return src;
  } catch {
    return null; // CORS / already-connected — caller falls back to el.volume
  }
}

/** Route a realtime stream (mic) through the bus. */
export function attachStream(stream, chanId, scope = "live") {
  const c = ensureAudio();
  if (!c || !stream) return null;
  try {
    const src = c.createMediaStreamSource(stream);
    src.connect(channel(chanId, scope));
    return src;
  } catch {
    return null;
  }
}

export function detachChannel(chanId, scope = "live") {
  const g = channels.get(chanKey(chanId, scope));
  if (g) {
    try {
      g.disconnect();
    } catch {
      /* already disconnected */
    }
    channels.delete(chanKey(chanId, scope));
  }
}
