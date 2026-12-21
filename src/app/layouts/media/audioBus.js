/**
 * Program audio buses — lives in the media control window only.
 *
 * The control window is the single audio authority for BOTH compositions.
 *
 * Per-source channel strip (keyed "scope:chanId"):
 *   source -> fader (volume, muted) -> channelMode matrix (stereo/left/
 *   right/mono) -> StereoPanner(pan) -> channel analyser -> two sends:
 *     - program send -> scope program bus -> (live: EQ+reverb) -> program
 *       analyser -> silent sink -> destination   (meters + future encoder)
 *     - monitor send -> scope monitor mix -> (live: mirror EQ) -> scope
 *       monitor gate -> destination               (what the operator hears)
 *
 * Destination is fed by the MONITOR chain only, so monitor:false /
 * mixMinus:true / muted remove a source from the room without touching the
 * program bus (which still feeds the master meters). Analyser nodes sit on
 * both paths so per-source and master meters never starve.
 *
 * Only ONE scope is monitored at a time (Wirecast rule): hearing preview
 * and live together would double the same program audio.
 */

const SCOPES = ["live", "preview"];
const MONITOR_KEY = "fp-monitor-audio"; // "live" | "preview" | "" (none)

let ctx = null;
const buses = new Map(); // scope -> bus graph
const channels = new Map(); // "scope:chanId" -> strip

// Which scope's monitor gate is open. Default "live" preserves the old
// always-audible program behaviour; "" mutes all local monitoring.
let monitorScope = (() => {
  try {
    const v = localStorage.getItem(MONITOR_KEY);
    return v === "preview" || v === "" ? v : "live";
  } catch {
    return "live";
  }
})();

const chanKey = (id, scope) => `${scope}:${id}`;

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
      // ---- program bus: meters only, never reaches speakers ----
      const master = ctx.createGain(); // program sum (was "master")
      master.gain.value = 1;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      // Program FX chain (3-band EQ + reverb send) sits between the program
      // bus and its analyser, so meters show the processed signal.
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
      // Pull the program analyser without making it audible: a zero-gain
      // sink still renders upstream so meters report real levels.
      const sink = ctx.createGain();
      sink.gain.value = 0;
      analyser.connect(sink);
      sink.connect(ctx.destination);

      // ---- monitor bus: the ONLY path to the speakers ----
      const monMix = ctx.createGain(); // sum of per-source monitor sends
      monMix.gain.value = 1;
      // Mirror of the program FX chain so what the operator hears matches
      // program tone (live only; preview stays dry like its program bus).
      let monEq = null;
      let monWet = null;
      let monTail = monMix;
      if (s === "live") {
        const mk = () => {
          const lo = ctx.createBiquadFilter();
          lo.type = "lowshelf";
          lo.frequency.value = 200;
          const mi = ctx.createBiquadFilter();
          mi.type = "peaking";
          mi.frequency.value = 1000;
          mi.Q.value = 1;
          const hi = ctx.createBiquadFilter();
          hi.type = "highshelf";
          hi.frequency.value = 6000;
          return { lo, mi, hi };
        };
        monEq = mk();
        monMix.connect(monEq.lo);
        monEq.lo.connect(monEq.mi);
        monEq.mi.connect(monEq.hi);
        monTail = monEq.hi;
        const conv = ctx.createConvolver();
        conv.buffer = impulseResponse(ctx, 1.8, 2.5);
        monWet = ctx.createGain();
        monWet.gain.value = 0;
        monEq.hi.connect(conv);
        conv.connect(monWet);
        // Wet joins at the monitor gate (below) — feeding it back into the
        // EQ tail would be an invalid cycle (no DelayNode in the loop).
      }
      // Scope monitor gate: only the monitored scope reaches the speakers.
      const mon = ctx.createGain();
      mon.gain.value = monitorScope === s ? 1 : 0;
      monTail.connect(mon);
      if (monWet) monWet.connect(mon);
      mon.connect(ctx.destination);

      buses.set(s, { master, analyser, eq, wet, mon, monMix, monEq, monWet });
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function getAnalyser(scope = "live") {
  return busFor(scope)?.analyser || null;
}

/** Currently monitored scope: "live" | "preview" | "" (all muted). */
export function getMonitorScope() {
  return monitorScope;
}

/**
 * Wirecast-style monitor select: pass "live" or "preview" to hear that
 * composition, or ""/null to mute all local monitoring. Switching scopes
 * never affects the program — the monitor gate IS the only speaker path,
 * so muting just silences the room.
 */
export function setMonitorScope(scope) {
  monitorScope = scope === "live" || scope === "preview" ? scope : "";
  try {
    localStorage.setItem(MONITOR_KEY, monitorScope);
  } catch {
    /* storage blocked */
  }
  const c = ensureAudio();
  if (!c) return;
  for (const s of SCOPES) {
    const b = buses.get(s);
    if (b?.mon) {
      b.mon.gain.setTargetAtTime(monitorScope === s ? 1 : 0, c.currentTime, 0.03);
    }
  }
}

const taps = new Map(); // scope -> AnalyserNode (beat detection tap on program bus)

/**
 * Extra wideband analyser tapped off a scope's program bus, for the beat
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

/**
 * Channel-mode gain matrix. The strip always runs source -> splitter(2) ->
 * four gains -> merger(2); the mode just sets which splitter outputs feed
 * which merger inputs (multiple connections to one input are summed, so
 * "mono" writes L+R into both sides).
 */
const MODE_GAINS = {
  stereo: { l0: 1, l1: 0, r0: 0, r1: 1 },
  left: { l0: 1, l1: 1, r0: 0, r1: 0 },
  right: { l0: 0, l1: 0, r0: 1, r1: 1 },
  mono: { l0: 0.5, l1: 0.5, r0: 0.5, r1: 0.5 },
};

/**
 * Get (or lazily build) the channel strip for "scope:chanId".
 * Sources attach to strip.fader; everything downstream is pre-wired.
 */
export function channel(id, scope = "live") {
  const bus = busFor(scope);
  if (!bus) return null;
  const key = chanKey(id, scope);
  if (!channels.has(key)) {
    const c = bus.master.context;
    const strip = {};
    strip.fader = c.createGain(); // volume + mute
    strip.fader.gain.value = 1;

    strip.split = c.createChannelSplitter(2);
    strip.merge = c.createChannelMerger(2);
    // gL* = left source channel, gR* = right source channel; second index is
    // the merger input (0 = out L, 1 = out R). Multiple feeds into one merger
    // input are summed, which is what makes "mono" downmix work.
    strip.gL0 = c.createGain();
    strip.gL1 = c.createGain();
    strip.gR0 = c.createGain();
    strip.gR1 = c.createGain();
    strip.split.connect(strip.gL0, 0);
    strip.split.connect(strip.gL1, 0);
    strip.split.connect(strip.gR0, 1);
    strip.split.connect(strip.gR1, 1);
    strip.gL0.connect(strip.merge, 0, 0);
    strip.gL1.connect(strip.merge, 0, 1);
    strip.gR0.connect(strip.merge, 0, 0);
    strip.gR1.connect(strip.merge, 0, 1);

    strip.pan = c.createStereoPanner ? c.createStereoPanner() : null;
    strip.analyser = c.createAnalyser();
    strip.analyser.fftSize = 256;
    strip.analyser.smoothingTimeConstant = 0.82;
    strip.progSend = c.createGain();
    strip.monSend = c.createGain();

    strip.fader.connect(strip.split);
    strip.merge.connect(strip.pan || strip.analyser);
    if (strip.pan) strip.pan.connect(strip.analyser);
    strip.analyser.connect(strip.progSend);
    strip.analyser.connect(strip.monSend);
    strip.progSend.connect(bus.master);
    strip.monSend.connect(bus.monMix);

    // Default matrix/state — applyChannel refines on first state pass.
    const m = MODE_GAINS.stereo;
    strip.gL0.gain.value = m.l0;
    strip.gL1.gain.value = m.l1;
    strip.gR0.gain.value = m.r0;
    strip.gR1.gain.value = m.r1;
    if (strip.pan) strip.pan.pan.value = 0;

    channels.set(key, strip);
  }
  return channels.get(key);
}

/**
 * Push the full per-source audio state into a strip. Called by MediaEngine
 * whenever shot audio fields change. `mutedEff` should already include any
 * engine-imposed silence (e.g. preview varispeed) — it zeroes the fader.
 */
export function applyChannel(scope, id, opts = {}) {
  const c = ensureAudio();
  const strip = channels.get(chanKey(id, scope));
  if (!c || !strip) return;
  const t = c.currentTime;
  const {
    volume = 1,
    muted = false,
    pan = 0,
    channelMode = "stereo",
    monitor = true,
    mixMinus = false,
  } = opts;
  strip.fader.gain.setTargetAtTime(
    muted ? 0 : Math.max(0, Math.min(1, volume)),
    t,
    0.03
  );
  if (strip.pan) {
    strip.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.03);
  }
  const m = MODE_GAINS[channelMode] || MODE_GAINS.stereo;
  strip.gL0.gain.setTargetAtTime(m.l0, t, 0.02);
  strip.gL1.gain.setTargetAtTime(m.l1, t, 0.02);
  strip.gR0.gain.setTargetAtTime(m.r0, t, 0.02);
  strip.gR1.gain.setTargetAtTime(m.r1, t, 0.02);
  // Monitor send: audible in the room only when the source opts in and
  // isn't muted or mix-minus'd. Never affects the program send.
  strip.monSend.gain.setTargetAtTime(
    monitor && !mixMinus && !muted ? 1 : 0,
    t,
    0.03
  );
}

/** Per-source level meter analyser (post-fader/pan/channel matrix). */
export function getChannelAnalyser(scope, id) {
  return channels.get(chanKey(id, scope))?.analyser || null;
}

/** Legacy volume-only setter — kept for existing callers. */
export function setChannelGain(id, value, scope = "live") {
  const c = ensureAudio();
  const strip = channels.get(chanKey(id, scope));
  if (!c || !strip) return;
  const v = Math.max(0, Math.min(1, value));
  strip.fader.gain.setTargetAtTime(v, c.currentTime, 0.05);
}

/** 3-band program EQ on the LIVE bus. gains in dB (-12..+12). */
export function setEQ({ bass = 0, mid = 0, treble = 0 } = {}) {
  const bus = busFor("live");
  if (!bus?.eq) return;
  const clamp = (v) => Math.max(-12, Math.min(12, v));
  bus.eq.low.gain.setTargetAtTime(clamp(bass), bus.eq.low.context.currentTime, 0.03);
  bus.eq.mid.gain.setTargetAtTime(clamp(mid), bus.eq.mid.context.currentTime, 0.03);
  bus.eq.high.gain.setTargetAtTime(clamp(treble), bus.eq.high.context.currentTime, 0.03);
  // Keep the monitor mirror in sync so the room hears the same tone.
  if (bus.monEq) {
    const t = bus.monEq.lo.context.currentTime;
    bus.monEq.lo.gain.setTargetAtTime(clamp(bass), t, 0.03);
    bus.monEq.mi.gain.setTargetAtTime(clamp(mid), t, 0.03);
    bus.monEq.hi.gain.setTargetAtTime(clamp(treble), t, 0.03);
  }
}

/** Reverb send amount on the LIVE bus (0..1 wet) — program and monitor. */
export function setReverb(amount = 0) {
  const bus = busFor("live");
  if (!bus?.wet) return;
  const v = Math.max(0, Math.min(1, amount)) * 0.6;
  bus.wet.gain.setTargetAtTime(v, bus.wet.context.currentTime, 0.05);
  if (bus.monWet) bus.monWet.gain.setTargetAtTime(v, bus.monWet.context.currentTime, 0.05);
}

/** Route a media element through a bus scope. Returns the source node or null. */
export function attachElement(el, chanId, scope = "live") {
  const c = ensureAudio();
  if (!c) return null;
  try {
    const strip = channel(chanId, scope);
    if (!strip) return null;
    const src = c.createMediaElementSource(el);
    src.connect(strip.fader);
    return src;
  } catch {
    return null; // CORS / already-connected — caller falls back to el.volume
  }
}

/** Route a realtime stream (mic/camera audio) through the bus. */
export function attachStream(stream, chanId, scope = "live") {
  const c = ensureAudio();
  if (!c || !stream) return null;
  try {
    const strip = channel(chanId, scope);
    if (!strip) return null;
    const src = c.createMediaStreamSource(stream);
    src.connect(strip.fader);
    return src;
  } catch {
    return null;
  }
}

export function detachChannel(chanId, scope = "live") {
  const key = chanKey(chanId, scope);
  const strip = channels.get(key);
  if (strip) {
    for (const n of [
      strip.fader, strip.split, strip.merge, strip.gL0, strip.gL1,
      strip.gR0, strip.gR1, strip.pan, strip.analyser, strip.progSend, strip.monSend,
    ]) {
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    channels.delete(key);
  }
}
