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
      // LIVE scope gets a program FX chain (3-band EQ + reverb send) between
      // the master and the analyser, so meters show the processed signal.
      // All nodes are transparent at their defaults; preview stays dry.
      let eq = null;
      let wet = null;
      if (s === "live") {
        const low = ctx.createBiquadFilter();
        low.type = "lowshelf";
        low.frequency.value = 200;
        const mid = ctx.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.value = 1000;
        mid.Q.value = 1;
        const high = ctx.createBiquadFilter();
        high.type = "highshelf";
        high.frequency.value = 6000;
        master.connect(low);
        low.connect(mid);
        mid.connect(high);
        high.connect(analyser);

        const conv = ctx.createConvolver();
        conv.buffer = impulseResponse(ctx, 1.8, 2.5);
        wet = ctx.createGain();
        wet.gain.value = 0;
        high.connect(conv);
        conv.connect(wet);
        wet.connect(analyser);

        eq = { low, mid, high };
      } else {
        master.connect(analyser);
      }
      if (s === "live") {
        analyser.connect(ctx.destination);
      } else {
        const mute = ctx.createGain();
        mute.gain.value = 0;
        analyser.connect(mute);
        mute.connect(ctx.destination);
      }
      buses.set(s, { master, analyser, eq, wet });
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function getAnalyser(scope = "live") {
  return busFor(scope)?.analyser || null;
}

const taps = new Map(); // scope -> AnalyserNode (beat detection tap on master)

/**
 * Extra wideband analyser tapped off a scope's master bus, for the beat
 * detector. Connects a second consumer to master — the program path is
 * untouched. fftSize 2048 / no smoothing gives the time resolution onset
 * detection needs.
 */
export function beatTap(scope = "live") {
  const bus = busFor(scope);
  if (!bus) return null;
  if (!taps.has(scope)) {
    const a = ctx.createAnalyser();
    a.fftSize = 2048;
    a.smoothingTimeConstant = 0;
    bus.master.connect(a);
    taps.set(scope, a);
  }
  return taps.get(scope);
}

export function getContext() {
  return ensureAudio();
}

export function audioState() {
  return ctx ? ctx.state : "none";
}

/** Generated stereo impulse response for the reverb convolver. */
function impulseResponse(c, seconds, decay) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return buf;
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

/** 3-band program EQ on the LIVE bus. gains in dB (-12..+12). */
export function setEQ({ bass = 0, mid = 0, treble = 0 } = {}) {
  const bus = busFor("live");
  if (!bus?.eq) return;
  const clamp = (v) => Math.max(-12, Math.min(12, v));
  bus.eq.low.gain.setTargetAtTime(clamp(bass), bus.eq.low.context.currentTime, 0.03);
  bus.eq.mid.gain.setTargetAtTime(clamp(mid), bus.eq.mid.context.currentTime, 0.03);
  bus.eq.high.gain.setTargetAtTime(clamp(treble), bus.eq.high.context.currentTime, 0.03);
}

/** Reverb send amount on the LIVE bus (0..1 wet). */
export function setReverb(amount = 0) {
  const bus = busFor("live");
  if (!bus?.wet) return;
  bus.wet.gain.setTargetAtTime(Math.max(0, Math.min(1, amount)) * 0.6, bus.wet.context.currentTime, 0.05);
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
