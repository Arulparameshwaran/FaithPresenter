/**
 * Onset + tempo beat detector for one program bus scope (live | preview).
 *
 * Runs in the control window (the only place the WebAudio graph lives) and
 * reports beats/tempo upward; MediaEngine forwards them over IPC so every
 * renderer (displays, preview/live pop-outs) can pulse beat-synced shots.
 *
 * Detection: spectral-flux onset strength with an adaptive mean+std
 * threshold, inter-onset-interval histogram for tempo (60–200 BPM), and a
 * predicted beat grid that keeps pulsing through quiet bars. Onsets landing
 * near the grid re-anchor it; off-grid onsets (8th-note pickups, vocals)
 * update the tempo estimate without moving the grid.
 */

const TICK_MS = 30;
const MIN_BPM = 60;
const MAX_BPM = 200;
const MAX_ONSETS = 48; // ~10s of history at typical tempo
const MAX_IOIS = 40;
const SILENCE_DB = -52;
const SILENCE_MS = 1200;
const BAND_SPLIT = 40; // ~860Hz at fftSize 2048/44.1kHz — kick/body vs hats

export class BeatDetector {
  /**
   * @param {AnalyserNode} analyser  wideband tap (fftSize 2048, no smoothing)
   * @param {object} opts
   * @param {(b:{t:number,bpm:number})=>void} opts.onBeat  confirmed beat
   * @param {(t:{bpm:number,conf:number,level:number})=>void} opts.onTempo ~2.5Hz
   * @param {number} opts.sensitivity 0..1 — higher = more onsets pass
   */
  constructor(analyser, { onBeat, onTempo, sensitivity = 0.55 } = {}) {
    this.a = analyser;
    this.onBeat = onBeat || (() => {});
    this.onTempo = onTempo || (() => {});
    this.sensitivity = sensitivity;

    this.freq = new Uint8Array(analyser.frequencyBinCount);
    this.prev = new Uint8Array(analyser.frequencyBinCount);
    this.avg = new Float32Array(analyser.frequencyBinCount); // per-band level EMA
    this.time = new Uint8Array(analyser.fftSize);

    this.fluxHistLo = [];
    this.fluxHistHi = [];
    this.onsets = []; // {t, s}
    this.iois = [];

    this.bpm = 0;
    this.conf = 0;
    this.period = 0; // seconds per beat once locked
    this.nextBeat = 0; // audio-context time of next predicted beat
    this.lastOnset = -1;
    this.lastTempoSend = 0;
    this.silentFor = 0;

    this.running = false;
    this.timer = null;
  }

  start() {
    if (this.running || !this.a) return;
    this.running = true;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop() {
    this.running = false;
    clearInterval(this.timer);
    this.timer = null;
  }

  tick() {
    const a = this.a;
    a.getByteFrequencyData(this.freq);
    a.getByteTimeDomainData(this.time);

    // Program level (RMS -> dBFS) for silence gating + tempo reports
    const n = this.time.length;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = (this.time[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / n);
    const db = rms > 1e-4 ? 20 * Math.log10(rms) : -100;

    // Spectral flux with whitening, split into LOW (kick/body) and HIGH
    // (snare/hats/vocals) bands — each band gets its own adaptive threshold.
    // A single broadband flux lets the loudest element set the noise floor,
    // so quiet kick-only beats get swallowed by kick+snare beats and the
    // tempo locks at half time. Per-band thresholds keep every transient.
    let fluxLo = 0;
    let fluxHi = 0;
    const m = this.freq.length;
    const split = Math.min(BAND_SPLIT, m);
    for (let i = 2; i < m; i++) {
      const d = this.freq[i] - this.prev[i];
      if (d > 0) {
        const w = d / (this.avg[i] + 8);
        if (i < split) fluxLo += w;
        else fluxHi += w;
      }
      this.avg[i] += (this.freq[i] - this.avg[i]) * 0.02; // ~1.5s time constant
    }
    fluxLo /= split - 2;
    fluxHi /= m - split;
    for (let i = 0; i < m; i++) this.prev[i] = this.freq[i];

    const now = a.context.currentTime;
    if (db < SILENCE_DB) {
      this.silentFor += TICK_MS;
      if (this.silentFor > SILENCE_MS) {
        // Music stopped — drop the grid so the next phrase re-locks cleanly.
        this.nextBeat = 0;
        this.period = 0;
        this.bpm = 0;
        this.conf = 0;
      }
    } else {
      this.silentFor = 0;
      this.detectOnset(now, fluxLo, fluxHi);
      this.advanceGrid(now);
    }

    if (now - this.lastTempoSend > 0.4) {
      this.lastTempoSend = now;
      this.onTempo({ bpm: this.bpm, conf: this.conf, level: db });
    }
  }

  detectOnset(now, fluxLo, fluxHi) {
    this.fluxHistLo.push(fluxLo);
    this.fluxHistHi.push(fluxHi);
    if (this.fluxHistLo.length > 50) {
      this.fluxHistLo.shift();
      this.fluxHistHi.shift();
    }

    const stats = (hist) => {
      let mean = 0;
      for (const v of hist) mean += v;
      mean /= hist.length;
      let varSum = 0;
      for (const v of hist) varSum += (v - mean) * (v - mean);
      return { mean, std: Math.sqrt(varSum / hist.length) };
    };
    const lo = stats(this.fluxHistLo);
    const hi = stats(this.fluxHistHi);

    const k = 2.9 - this.sensitivity * 1.7; // sens 0 -> 2.9, sens 1 -> 1.2
    const hit =
      fluxLo > lo.mean + k * lo.std + 0.01 ||
      fluxHi > hi.mean + k * hi.std + 0.01;
    if (!hit) return;
    if (now - this.lastOnset < 0.22) return; // refractory period

    this.lastOnset = now;
    this.recordOnset(now);
  }

  recordOnset(t) {
    this.onsets.push({ t });
    if (this.onsets.length > MAX_ONSETS) this.onsets.shift();

    const prev = this.onsets[this.onsets.length - 2];
    if (prev) {
      const ioi = t - prev.t;
      if (ioi >= 0.28 && ioi <= 1.3) {
        this.iois.push(ioi);
        if (this.iois.length > MAX_IOIS) this.iois.shift();
        this.estimateBpm();
      }
    }

    if (this.period > 0 && this.nextBeat > 0) {
      // Locked: only onsets near the predicted grid are beats. Near ones
      // re-anchor the grid (phase correction); far ones are syncopation.
      const tol = Math.max(0.09, this.period * 0.28);
      if (Math.abs(t - this.nextBeat) <= tol) {
        this.nextBeat = t + this.period;
        this.emit(t);
      }
    } else {
      // Not locked yet — pulse on raw onsets so the crowd still moves.
      this.emit(t);
    }
  }

  /** Predicted-grid beats keep the pulse alive between detected onsets. */
  advanceGrid(now) {
    if (!(this.period > 0) || !(this.nextBeat > 0) || now < this.nextBeat) return;
    this.emit(this.nextBeat);
    this.nextBeat += this.period;
    // After a stall (hidden window, GC pause) skip beats too far in the
    // past instead of bursting several at once.
    while (this.nextBeat <= now - this.period) this.nextBeat += this.period;
    if (this.nextBeat <= now) this.nextBeat += this.period;
  }

  emit(t) {
    this.onBeat({ t, bpm: this.bpm });
  }

  /** Tempo from an IOI histogram (2 BPM bins over the recent window). */
  estimateBpm() {
    if (this.iois.length < 4) {
      this.bpm = 0;
      this.conf = 0;
      return;
    }
    const hist = new Map();
    let total = 0;
    for (const ioi of this.iois) {
      const bpm = 60 / ioi;
      if (bpm < MIN_BPM || bpm > MAX_BPM) continue;
      const bin = Math.round(bpm / 2) * 2;
      hist.set(bin, (hist.get(bin) || 0) + 1);
      total++;
    }
    let best = 0;
    let bestN = 0;
    for (const [b, n] of hist) {
      if (n > bestN) {
        bestN = n;
        best = b;
      }
    }
    this.conf = total ? bestN / total : 0;
    if (this.conf >= 0.34 && best >= MIN_BPM) {
      const period = 60 / best;
      // (Re)anchor the grid on the latest onset when locking fresh or when
      // the tempo estimate jumps — keeps phase glued to the real transients.
      const last = this.onsets[this.onsets.length - 1];
      if (last && (!this.period || Math.abs(period - this.period) > 0.05)) {
        this.nextBeat = last.t + period;
      }
      this.period = period;
      this.bpm = best;
    } else if (best) {
      this.bpm = best; // report candidate even below lock threshold
    }
  }
}
