/**
 * Program audio buses — lives in the media control window only.
 *
 * The control window is the single audio authority for all compositions.
 *
 * Per-source channel strip (keyed "scope:chanId"):
 *   source -> fader (volume, muted) -> channelMode matrix (stereo/left/
 *   right/mono) -> StereoPanner(pan) -> channel analyser -> two sends:
 *     - program send -> scope program bus -> (live outputs: EQ+reverb)
 *       -> program analyser -> silent sink -> destination (meters)
 *     - monitor send -> scope monitor mix -> (live outputs: mirror EQ)
 *       -> scope monitor gate -> destination (what the operator hears)
 *
 * Destination is fed by the MONITOR chain only, so monitor:false /
 * mixMinus:true / muted remove a source from the room without touching the
 * program bus (which still feeds the master meters). Analyser nodes sit on
 * both paths so per-source and master meters never starve.
 *
 * Only ONE scope is monitored at a time (Wirecast rule): hearing preview
 * and live together would double the same program audio.
 */

const SCOPES = ["preview", "streamPreview", "localLive", "streamLive"];
const PROGRAM_SCOPES = new Set(["localLive", "streamLive"]);
const MONITOR_KEY = "fp-monitor-audio"; // comp | "" (none)

let ctx = null;
const buses = new Map(); // scope -> bus graph
const channels = new Map(); // "scope:chanId" -> strip

function normalizeScope(scope) {
  if (scope === "live") return "localLive"; // pre-split persisted value
  return SCOPES.includes(scope) ? scope : "";
}

// Which scope's monitor gate is open. Default "localLive" preserves the old
// always-audible program behaviour; "" mutes all local monitoring.
let monitorScope = (() => {
  try {
    const v = localStorage.getItem(MONITOR_KEY);
    return normalizeScope(v) || (v === "" ? "" : "localLive");
  } catch {
    return "localLive";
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
    // Pin to 48 kHz: the stream encoder's PCM input args are fixed at
    // ffmpeg spawn time, so the tap must emit a known rate.
    try {
      ctx = new AC({ sampleRate: 48000 });
    } catch {
      ctx = new AC();
    }
    for (const s of SCOPES) {
      // ---- program bus: meters only, never reaches speakers ----
      const master = ctx.createGain(); // program sum (was "master")
      master.gain.value = 1;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      // Program FX chain (3-band EQ + reverb send) sits between each live
      // program bus and its analyser, so meters show the processed signal.
      // All nodes are transparent at their defaults; preview stays dry.
      let eq = null;
      let wet = null;
      if (PROGRAM_SCOPES.has(s)) {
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
      // program tone (live outputs only; preview stays dry like its bus).
      let monEq = null;
      let monWet = null;
      let monTail = monMix;
      if (PROGRAM_SCOPES.has(s)) {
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

export function getAnalyser(scope = "localLive") {
  return busFor(scope)?.analyser || null;
}

/** Currently monitored composition: preview | localLive | streamLive | "". */
export function getMonitorScope() {
  return monitorScope;
}

/**
 * Wirecast-style monitor select: pass a composition name to hear that
 * output, or ""/null to mute all local monitoring. Switching scopes
 * never affects the program — the monitor gate IS the only speaker path,
 * so muting just silences the room.
 */
export function setMonitorScope(scope) {
  monitorScope = scope == null || scope === "" ? "" : normalizeScope(scope);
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
export function beatTap(scope = "localLive") {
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
export function channel(id, scope = "localLive") {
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
export function setChannelGain(id, value, scope = "localLive") {
  const c = ensureAudio();
  const strip = channels.get(chanKey(id, scope));
  if (!c || !strip) return;
  const v = Math.max(0, Math.min(1, value));
  strip.fader.gain.setTargetAtTime(v, c.currentTime, 0.05);
}

/** 3-band program EQ on both live output buses. gains in dB (-12..+12). */
export function setEQ({ bass = 0, mid = 0, treble = 0 } = {}) {
  const clamp = (v) => Math.max(-12, Math.min(12, v));
  for (const scope of PROGRAM_SCOPES) {
    const bus = busFor(scope);
    if (!bus?.eq) continue;
    const t = bus.eq.low.context.currentTime;
    bus.eq.low.gain.setTargetAtTime(clamp(bass), t, 0.03);
    bus.eq.mid.gain.setTargetAtTime(clamp(mid), t, 0.03);
    bus.eq.high.gain.setTargetAtTime(clamp(treble), t, 0.03);
    // Keep the monitor mirror in sync so the room hears the same tone.
    if (bus.monEq) {
      bus.monEq.lo.gain.setTargetAtTime(clamp(bass), t, 0.03);
      bus.monEq.mi.gain.setTargetAtTime(clamp(mid), t, 0.03);
      bus.monEq.hi.gain.setTargetAtTime(clamp(treble), t, 0.03);
    }
  }
}

/** Reverb send amount on both live output buses (0..1 wet). */
export function setReverb(amount = 0) {
  const v = Math.max(0, Math.min(1, amount)) * 0.6;
  for (const scope of PROGRAM_SCOPES) {
    const bus = busFor(scope);
    if (!bus?.wet) continue;
    const t = bus.wet.context.currentTime;
    bus.wet.gain.setTargetAtTime(v, t, 0.05);
    if (bus.monWet) bus.monWet.gain.setTargetAtTime(v, t, 0.05);
  }
}

/** Route a media element through a bus scope. Returns the source node or null. */
export function attachElement(el, chanId, scope = "localLive") {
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
export function attachStream(stream, chanId, scope = "localLive") {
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

export function detachChannel(chanId, scope = "localLive") {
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

// ---------- program output taps (master out -> ffmpeg stdin) ----------
//
// Passive extra consumers tapped off a scope's program bus AFTER its
// EQ/reverb chain (the analyser sits at the end of that chain, so it
// carries the processed master). Chunks of interleaved Float32 stereo PCM
// at the context rate (pinned to 48 kHz) are posted over IPC and written
// to an ffmpeg audio stdin pipe. Two independent taps exist:
//  - stream tap (setStreamTap): feeds the RTMPS stream's audio pipe
// The monitor/sink path to the speakers is untouched — local audio output
// is preserved.

const TAP_CHUNK = 4096; // frames per IPC message (~85 ms @ 48 kHz)

// AudioWorklet source is inlined and loaded through a Blob URL: under the
// production file:// origin, addModule() of a bundled asset URL can be
// blocked by module-script CORS rules, while blob: URLs load fine. If even
// that fails, the ScriptProcessorNode fallback below takes over.
const TAP_WORKLET = `
class FPProgramTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = ${TAP_CHUNK};
    this.buf = new Float32Array(this.chunk * 2);
    this.n = 0;
  }
  flush() {
    const out = this.buf.slice(0, this.n * 2);
    this.port.postMessage(out, [out.buffer]);
    this.n = 0;
  }
  process(inputs) {
    const inp = inputs[0];
    if (inp && inp.length) {
      const L = inp[0];
      const R = inp.length > 1 ? inp[1] : inp[0];
      for (let i = 0; i < L.length; i++) {
        if (this.n >= this.chunk) this.flush();
        this.buf[this.n * 2] = L[i];
        this.buf[this.n * 2 + 1] = R[i];
        this.n++;
      }
    }
    return true;
  }
}
registerProcessor("fp-program-tap", FPProgramTap);
`;

/**
 * Build one program tap. `send(scope, arrayBuffer)` is invoked per PCM
 * chunk.
 */
function makeProgramTap(send) {
  let node = null; // AudioWorkletNode | ScriptProcessorNode
  let gain = null; // zero-gain bridge keeping the node in the render graph
  let promise = null;
  let connected = false;
  let connectedScope = null;
  let wanted = false;
  let scope = "streamLive";
  let warned = false;

  function sendPcm(f32) {
    try {
      send(scope, f32.buffer);
    } catch {
      /* consumer stopped / IPC gone — main drops stray chunks anyway */
    }
  }

  /** ScriptProcessor fallback: same chunking, done on the main thread. */
  function scriptTapProcess(ev) {
    const buf = ev.inputBuffer;
    const n = buf.length;
    const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
    const left = buf.getChannelData(0);
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      out[i * 2] = left[i];
      out[i * 2 + 1] = ch1 ? ch1[i] : left[i];
    }
    sendPcm(out);
  }

  async function build(sc) {
    const c = ensureAudio();
    const bus = buses.get(sc);
    if (!c || !bus) return null;
    if (c.sampleRate !== 48000 && !warned) {
      warned = true;
      console.warn(
        `program tap: AudioContext ran at ${c.sampleRate} Hz, expected 48000 — output audio may be mistimed`
      );
    }
    // Zero-gain bridge to destination: keeps the tap node in the render
    // graph (nodes with no path to destination are never pulled) without
    // making it audible — the monitor chain remains the only speaker path.
    const g = c.createGain();
    g.gain.value = 0;
    g.connect(c.destination);
    gain = g;
    try {
      const url = URL.createObjectURL(
        new Blob([TAP_WORKLET], { type: "text/javascript" })
      );
      try {
        await c.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      const nd = new AudioWorkletNode(c, "fp-program-tap", {
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      nd.port.onmessage = (ev) => {
        const f32 = ev.data instanceof Float32Array ? ev.data : new Float32Array(ev.data);
        sendPcm(f32);
      };
      return nd;
    } catch (err) {
      console.warn("program tap: AudioWorklet unavailable, using ScriptProcessor fallback:", err);
      const nd = c.createScriptProcessor(TAP_CHUNK, 2, 2);
      nd.onaudioprocess = scriptTapProcess;
      return nd;
    }
  }

  function disconnect() {
    const bus = buses.get(connectedScope);
    if (node && connected) {
      try {
        bus?.analyser.disconnect(node);
      } catch {
        /* already disconnected */
      }
      try {
        node.disconnect(); // node -> zero-gain bridge
      } catch {
        /* already disconnected */
      }
    }
    connected = false;
    connectedScope = null;
  }

  /** Enable/disable the tap. Idempotent; the node is built lazily on
   *  first enable and kept (disconnected) afterwards. */
  function set(enabled, sc = "streamLive") {
    wanted = !!enabled;
    scope = PROGRAM_SCOPES.has(sc) ? sc : "streamLive";
    if (!enabled) {
      disconnect();
      return;
    }
    const c = ensureAudio();
    const bus = buses.get(scope);
    if (!c || !bus) return;
    if (node) {
      if (connected && connectedScope && connectedScope !== scope) {
        disconnect();
      }
      if (!connected) {
        try {
          bus.analyser.connect(node);
          node.connect(gain);
          connected = true;
          connectedScope = scope;
        } catch {
          /* already connected */
        }
      }
      return;
    }
    if (promise) {
      promise.then(() => {
        if (wanted) set(true, scope);
      });
      return;
    }
    promise = build(scope).then((nd) => {
      node = nd;
      promise = null;
      if (nd && wanted && !connected) {
        bus.analyser.connect(nd);
        nd.connect(gain);
        connected = true;
        connectedScope = scope;
      }
      return nd;
    });
  }

  return { set };
}

// Stream tap: while a "program"-source stream is up, feed the processed
// program master to ffmpeg's RTMPS audio stdin (untagged PCM — the stream
// service owns exactly one audio pipe).
const streamTap = makeProgramTap((_scope, buf) => {
  try {
    window.streamApi?.sendAudio?.(buf);
  } catch {
    /* stream stopped / IPC gone */
  }
});

/**
 * Enable/disable the stream program-master tap. Idempotent; the node is
 * built lazily on first enable and kept (disconnected) afterwards.
 * Only meaningful in the control window — the sole audio authority.
 */
export function setStreamTap(enabled, scope = "streamLive") {
  streamTap.set(enabled, scope);
}

// Recording has a separate node and IPC channel: enabling it can never
// change the stream tap's scope, state, or RTMPS audio feed.
let recordingTapNode = null;
let recordingTapGain = null;
let recordingTapPromise = null;
let recordingTapConnected = false;
let recordingTapScope = null;
let recordingTapWanted = false;
let recordingTapWarned = false;

const RECORDING_TAP_WORKLET = `
class FPRecordingTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = ${STREAM_TAP_CHUNK};
    this.buf = new Float32Array(this.chunk * 2);
    this.n = 0;
  }
  flush() {
    const out = this.buf.slice(0, this.n * 2);
    this.port.postMessage(out, [out.buffer]);
    this.n = 0;
  }
  process(inputs) {
    const inp = inputs[0];
    if (inp && inp.length) {
      const L = inp[0];
      const R = inp.length > 1 ? inp[1] : inp[0];
      for (let i = 0; i < L.length; i++) {
        if (this.n >= this.chunk) this.flush();
        this.buf[this.n * 2] = L[i];
        this.buf[this.n * 2 + 1] = R[i];
        this.n++;
      }
    }
    return true;
  }
}
registerProcessor("fp-recording-tap", FPRecordingTap);
`;

function sendRecordingPcm(pcm) {
  try {
    window.recordingApi?.sendAudio?.(pcm.buffer);
  } catch {
    /* Recording IPC may close between tap callbacks. */
  }
}

function scriptRecordingTapProcess(event) {
  const buffer = event.inputBuffer;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const pcm = new Float32Array(buffer.length * 2);
  for (let i = 0; i < buffer.length; i++) {
    pcm[i * 2] = left[i];
    pcm[i * 2 + 1] = right[i];
  }
  sendRecordingPcm(pcm);
}

async function buildRecordingTap(scope) {
  const c = ensureAudio();
  const bus = buses.get(scope);
  if (!c || !bus) return null;
  const gain = c.createGain();
  gain.gain.value = 0;
  gain.connect(c.destination);
  recordingTapGain = gain;
  try {
    const url = URL.createObjectURL(new Blob([RECORDING_TAP_WORKLET], { type: "text/javascript" }));
    try {
      await c.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const node = new AudioWorkletNode(c, "fp-recording-tap", {
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    node.port.onmessage = (event) => {
      const pcm = event.data instanceof Float32Array ? event.data : new Float32Array(event.data);
      sendRecordingPcm(pcm);
    };
    return node;
  } catch (error) {
    if (!recordingTapWarned) {
      recordingTapWarned = true;
      console.warn("recording tap: AudioWorklet unavailable, using ScriptProcessor fallback:", error);
    }
    const node = c.createScriptProcessor(STREAM_TAP_CHUNK, 2, 2);
    node.onaudioprocess = scriptRecordingTapProcess;
    return node;
  }
}

export function setRecordingTap(enabled, scope = "localLive") {
  recordingTapWanted = !!enabled && PROGRAM_SCOPES.has(scope);
  const requestedScope = PROGRAM_SCOPES.has(scope) ? scope : "localLive";
  if (!recordingTapWanted) {
    const bus = buses.get(recordingTapScope);
    if (recordingTapNode && recordingTapConnected) {
      try { bus?.analyser.disconnect(recordingTapNode); } catch { /* already disconnected */ }
      try { recordingTapNode.disconnect(); } catch { /* already disconnected */ }
      recordingTapConnected = false;
      recordingTapScope = null;
    }
    return;
  }
  if (recordingTapPromise) {
    recordingTapPromise.then(() => {
      if (recordingTapWanted) setRecordingTap(true, requestedScope);
    });
    return;
  }
  if (recordingTapNode && recordingTapConnected && recordingTapScope !== requestedScope) {
    try { buses.get(recordingTapScope)?.analyser.disconnect(recordingTapNode); } catch { /* disconnected */ }
    try { recordingTapNode.disconnect(); } catch { /* disconnected */ }
    recordingTapConnected = false;
    recordingTapScope = null;
  }
  const bus = buses.get(requestedScope);
  if (!bus) return;
  if (recordingTapNode) {
    if (!recordingTapConnected) {
      bus.analyser.connect(recordingTapNode);
      recordingTapNode.connect(recordingTapGain);
      recordingTapConnected = true;
      recordingTapScope = requestedScope;
    }
    return;
  }
  recordingTapPromise = buildRecordingTap(requestedScope).then((node) => {
    recordingTapNode = node;
    recordingTapPromise = null;
    if (node && recordingTapWanted && !recordingTapConnected) {
      buses.get(requestedScope)?.analyser.connect(node);
      node.connect(recordingTapGain);
      recordingTapConnected = true;
      recordingTapScope = requestedScope;
    }
  });
}
