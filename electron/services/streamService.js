import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { app } from "electron";
import { findFfmpeg, resolveEncoder, verifyEncoder } from "./ffmpeg.js";
import {
  credentialStatus,
  getStreamKey,
  getStreamUrl,
} from "./streamCredentials.js";
import {
  DEFAULT_STREAM_SETTINGS,
  sanitizeStreamSettings,
  testcardInputArgs,
  createProgramSource,
  encoderOutputArgs,
} from "./streamSources.js";
import { isHardwareEncoder } from "./encoders.js";

/**
 * YouTube Live streaming service — owns the FFmpeg child process and its
 * lifecycle. Runs entirely in the main process; renderers only ever see
 * the sanitized status snapshot (never the stream key or raw ffmpeg args).
 *
 * States: offline → connecting → live ⇄ reconnecting → stopping → offline,
 * with error on failure. "live" is only reported once FFmpeg's progress
 * stream shows frames actually flowing — process spawn alone is not enough.
 */

const MAX_ATTEMPTS = 3; // initial try + 2 reconnects
const RETRY_DELAYS_MS = [2000, 5000, 10000];
const CONNECT_TIMEOUT_MS = 25000;
const KILL_GRACE_MS = 4000;
const EMIT_INTERVAL_MS = 500;
// Program audio arrives as ~85 ms Float32 chunks (~32 KB each, ~384 KB/s).
// stdin fd 3 is only fed for the "program" source; anything larger than a
// single chunk is rejected, and writes are dropped once ffmpeg falls more
// than ~2.7 s behind so a stalled encoder can't grow an unbounded queue.
const MAX_AUDIO_CHUNK_BYTES = 256 * 1024;
const AUDIO_STDIN_CAP_BYTES = 1024 * 1024;
// The program audio input is `-re`-paced raw PCM on pipe:3 — if the
// renderer tap stops (or never starts, e.g. bible on air), ffmpeg's read
// blocks and the whole encode stalls. Keep the pipe fed with digital
// silence whenever real chunks stop arriving.
const AUDIO_KEEPALIVE_MS = 85; // ~one 4096-frame chunk @ 48 kHz
const AUDIO_SILENCE = Buffer.alloc(4096 * 2 * 4);
const AUDIO_STALL_MS = 1000;

/** Protocol-evidence flags collected from ffmpeg's RTMP/TCP debug logs. */
function freshLink() {
  return { tcp: false, rtmpHandshake: false, connectAck: false, publishSent: false };
}

/**
 * Furthest ingest stage with positive evidence. NOTE: even "transmitting"
 * only proves ffmpeg is writing to the socket at speed — FFmpeg does not
 * surface YouTube's NetStream.Publish.Start acknowledgement, so remote
 * ingest is never "confirmed" programmatically. YouTube Studio is ground
 * truth.
 */
function ingestLevel(link, transmitting) {
  if (transmitting) return "transmitting";
  if (link.publishSent) return "publish-sent";
  if (link.connectAck) return "connect-ack";
  if (link.rtmpHandshake) return "rtmp-handshake";
  if (link.tcp) return "tcp-connected";
  return "connecting";
}

function settingsPath() {
  return path.join(app.getPath("userData"), "stream-settings.json");
}

function loadSettings() {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), "utf8"));
    return sanitizeStreamSettings({ ...DEFAULT_STREAM_SETTINGS, ...raw });
  } catch {
    return { ...DEFAULT_STREAM_SETTINGS };
  }
}

function saveSettingsFile(settings) {
  try {
    mkdirSync(path.dirname(settingsPath()), { recursive: true });
    writeFileSync(settingsPath(), JSON.stringify(settings));
  } catch (err) {
    console.error("Failed to save stream settings:", err.message);
  }
}

export class StreamService {
  /**
   * @param {object} opts
   * @param {(status:object)=>void} opts.onStatus broadcast sink
   * @param {{ensure:()=>Promise<void>, get:()=>object|null}} opts.capture
   *        program-frame capture hooks supplied by main.js
   */
  constructor({ onStatus, capture }) {
    this.onStatus = onStatus || (() => {});
    this.capture = capture || { ensure: async () => {}, get: () => null };

    this.state = "offline";
    this.proc = null;
    this.source = null; // program-source handle {args, audio, close}
    this.audioPipe = false; // stdin fd 3 carries program PCM for this proc
    this.session = null; // { key, cfg } — key lives only in main memory
    this.attempt = 0;
    this.retryTimer = null;
    this.killTimer = null;
    this.connectTimer = null;
    this.stopRequested = false;
    this.lastError = "";
    this.liveAt = 0;
    this.stats = { outTimeSec: 0, fps: 0, bitrateKbps: 0, speed: 1, audioDropped: 0, videoStarted: false, framesDropped: 0 };
    this.encoderUsed = "";
    this.encoderNote = "";
    this.encoderFallbackUsed = false;
    // Ingest-evidence ladder parsed from ffmpeg's debug-level [rtmp @]/[tcp @]
    // log lines. Local encode progress (stats.outTimeSec) is NOT proof that
    // YouTube is receiving — these flags are the protocol-level evidence.
    this.link = freshLink();
    this.stderrTail = [];
    this.lastEmit = 0;
    this.liveAt = 0;

    this.settings = loadSettings();
    this.ffmpeg = { checking: true };
    findFfmpeg().then((found) => {
      this.ffmpeg = found
        ? {
            available: true,
            path: found.path,
            version: found.version,
            encoders: found.encoders || [],
          }
        : { available: false, error: "ffmpeg executable not found on PATH", encoders: [] };
      this.emit(true);
    });
  }

  // ---------- status ----------

  getStatus() {
    return {
      state: this.state,
      lastError: this.lastError,
      settings: { ...this.settings },
      ffmpeg: { ...this.ffmpeg },
      credentials: credentialStatus(),
      stats:
        this.state === "live" || this.state === "connecting" || this.state === "reconnecting"
          ? {
              ...this.stats,
              // Live frame-pump counters (program source only) — capture
              // cadence, JPEG-encode reuse, and queue depth for diagnostics.
              frames: this.source?.stats
                ? {
                    captured: this.source.stats.captured,
                    reused: this.source.stats.reused,
                    skipped: this.source.stats.skipped,
                    noFrame: this.source.stats.noFrame,
                    encodeMsTotal: Math.round(this.source.stats.encodeMs),
                    lastFrameKB: Math.round((this.source.stats.lastFrameBytes || 0) / 1024),
                  }
                : null,
              queueBytes: this.proc?.stdin?.writableLength ?? 0,
              uptimeSec: this.liveAt ? Math.round((Date.now() - this.liveAt) / 1000) : 0,
            }
          : null,
      encoder: this.encoderUsed || null,
      encoderNote: this.encoderNote || null,
      link: { ...this.link },
      ingest: ingestLevel(this.link, this.stats.outTimeSec > 0),
      canStart: this.state === "offline" || this.state === "error",
    };
  }

  emit(force = false) {
    const now = Date.now();
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return;
    this.lastEmit = now;
    this.onStatus(this.getStatus());
  }

  _setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.emit(true);
  }

  // ---------- lifecycle ----------

  saveSettings(raw = {}) {
    if (["connecting", "live", "reconnecting", "stopping"].includes(this.state)) {
      throw new Error("Stop the stream before changing quality settings");
    }
    this.settings = sanitizeStreamSettings({ ...this.settings, ...raw });
    saveSettingsFile(this.settings);
    this.emit(true);
    return this.getStatus();
  }

  async start(raw = {}) {
    if (!["offline", "error"].includes(this.state)) {
      throw new Error("A stream is already active");
    }
    const cfg = sanitizeStreamSettings({ ...this.settings, ...raw });
    const key = getStreamKey();
    const url = getStreamUrl();
    if (!key || !url) throw new Error("Configure a YouTube stream key first");
    if (this.ffmpeg.checking) {
      throw new Error("Still checking for FFmpeg — try again in a moment");
    }
    if (!this.ffmpeg.available) {
      throw new Error(
        `FFmpeg not found${this.ffmpeg.error ? ` (${this.ffmpeg.error})` : ""} — install ffmpeg and restart`
      );
    }
    // "auto" resolves below; explicit encoders must exist in this ffmpeg
    // build — presence in the UI whitelist does not imply the binary was
    // compiled with them.
    if (
      cfg.encoder !== "auto" &&
      cfg.encoder !== "libx264" &&
      !(this.ffmpeg.encoders || []).includes(cfg.encoder)
    ) {
      throw new Error(
        `Encoder "${cfg.encoder}" is not available in this FFmpeg build — choose Software (x264) or another detected encoder`
      );
    }
    // Enter "connecting" BEFORE the encoder probe awaits — otherwise two
    // rapid start() calls could both pass the state guard while probing.
    // stop() during the probe sets stopRequested, which _spawn honors.
    this._setState("connecting");
    // Resolve "auto" (and verify explicit hardware picks) to a concrete
    // encoder. A compile-listed encoder can still fail at runtime (missing
    // driver/device), so hardware selections are probe-verified with a real
    // encode before we commit — falling back to libx264 with a note rather
    // than burning the connect timeout on a dead encoder.
    this.encoderNote = "";
    let resolvedEncoder = cfg.encoder;
    if (cfg.encoder === "auto") {
      const r = await resolveEncoder({
        ffmpegPath: this.ffmpeg.path,
        encoders: this.ffmpeg.encoders,
        requested: "auto",
      });
      resolvedEncoder = r.encoder;
      if (r.probed.length) {
        this.encoderNote = `Hardware encoder(s) ${r.probed.join(", ")} listed but failed verification — using ${resolvedEncoder}`;
      }
    } else if (isHardwareEncoder(cfg.encoder)) {
      const ok = await verifyEncoder(this.ffmpeg.path, cfg.encoder);
      if (!ok) {
        resolvedEncoder = "libx264";
        this.encoderNote = `Encoder "${cfg.encoder}" failed verification on this machine — using Software (x264)`;
      }
    }
    this.settings = cfg; // user's choice (incl. "auto") is what persists
    saveSettingsFile(cfg);
    this.session = { key, url, cfg: { ...cfg, encoder: resolvedEncoder } };
    this.encoderUsed = resolvedEncoder;
    this.encoderFallbackUsed = false;
    this.attempt = 0;
    this.lastError = "";
    this.stats = { outTimeSec: 0, fps: 0, bitrateKbps: 0, speed: 1, audioDropped: 0, videoStarted: false, framesDropped: 0 };
    await this._spawn();
    return this.getStatus();
  }

  stop() {
    if (this.state === "reconnecting") {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
      this.session = null;
      this._setState("offline");
      return this.getStatus();
    }
    if (this.state === "offline" || this.state === "error") {
      this.session = null;
      this._setState("offline");
      return this.getStatus();
    }
    this.stopRequested = true;
    this._setState("stopping");
    this._kill();
    if (!this.proc) this._setState("offline"); // edge: nothing to kill
    return this.getStatus();
  }

  /** App-quit path: SIGTERM, brief grace, SIGKILL. Never throws. */
  async shutdown() {
    this.stopRequested = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.connectTimer);
    this._closeSource();
    const p = this.proc;
    if (!p) return;
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try { p.kill("SIGKILL"); } catch { /* gone */ }
        resolve();
      }, 1500);
      p.once("close", () => {
        clearTimeout(t);
        resolve();
      });
      try { p.kill("SIGTERM"); } catch { clearTimeout(t); resolve(); }
    });
  }

  // ---------- ffmpeg process ----------

  async _spawn() {
    if (this.stopRequested || !this.session) {
      // Abort consumes the stop request so the next start() isn't blocked.
      this.stopRequested = false;
      this.session = null; // don't keep the key in memory after an aborted start
      this._setState("offline");
      return;
    }
    this.attempt += 1;
    this.liveAt = 0;
    this.link = freshLink();
    this._setState("connecting");
    const { url, cfg } = this.session;

    let inputArgs;
    let source = null;
    try {
      if (cfg.source === "program") {
        source = await createProgramSource(cfg, {
          ...this.capture,
          write: (buf) => this._writeStdin(buf),
        });
      } else {
        inputArgs = testcardInputArgs(cfg);
      }
      if (source) inputArgs = source.args;
    } catch (err) {
      this._fail(`Video source failed: ${err.message}`);
      return;
    }
    this.source = source;
    this.audioPipe = !!source?.audio;
    // Renderer gates its audio tap on this flag so the first program audio
    // sample is captured ~one quantum after the first video frame — that's
    // what keeps A/V aligned (raw PCM carries no timestamps of its own).
    this.stats.videoStarted = false;
    // Stop may have been requested while the capture target was being
    // prepared — bail out before launching FFmpeg.
    if (this.stopRequested || !this.session) {
      this.stopRequested = false;
      this.session = null;
      this._closeSource();
      this._setState("offline");
      return;
    }

    const args = [
      "-hide_banner",
      "-nostats",
      // debug (not warning): the RTMP handshake/publish markers that feed
      // the `link`/`ingest` status only exist at AV_LOG_DEBUG. Volume is
      // ~650 short lines/s worst case (MJPEG decode chatter) — drained and
      // filtered cheaply; nothing is written to disk.
      "-loglevel", "debug",
      "-progress", "pipe:1",
      ...inputArgs,
      ...encoderOutputArgs(cfg, url),
    ];

    let proc;
    try {
      proc = spawn(this.ffmpeg.path, args, {
        // fd 0 = MJPEG video frames, fd 3 = program PCM audio (program
        // source only; unused pipes are simply never written to).
        stdio: ["pipe", "pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      this._closeSource();
      this._fail(`Failed to launch FFmpeg: ${err.message}`);
      return;
    }
    this.proc = proc;
    this.lastAudioAt = 0;
    clearInterval(this.audioKeepalive);
    this.audioKeepalive = this.audioPipe
      ? setInterval(() => this._feedAudioKeepalive(), AUDIO_KEEPALIVE_MS)
      : null;

    this.stderrTail = [];
    proc.stderr.on("data", (d) => {
      for (const raw of d.toString().split("\n")) {
        const line = raw.trim();
        if (!line) continue;
        const clean = this._sanitize(line);
        // Protocol-evidence markers (already key-redacted by _sanitize).
        if (clean.includes("[tcp @") && clean.includes("Successfully connected")) {
          this.link.tcp = true;
        } else if (clean.includes("[rtmp @")) {
          if (clean.includes("Type answer") || clean.includes("Server version")) {
            this.link.rtmpHandshake = true;
          }
          if (clean.includes("Window acknowledgement size")) {
            this.link.connectAck = true;
          }
          if (clean.includes("Sending publish command")) {
            this.link.publishSent = true;
          }
        }
        this.stderrTail.push(clean);
        if (this.stderrTail.length > 60) this.stderrTail.shift();
      }
      this.emit(); // link flags may have advanced — throttled internally
    });
    proc.stdout.on("data", (d) => this._onProgress(d));
    proc.stdin.on("error", () => {}); // EPIPE once ffmpeg exits — harmless
    // fd 3 (program PCM audio) needs the same EPIPE guard — a write racing
    // ffmpeg's exit otherwise crashes the main process via an unhandled
    // 'error' event on the socket.
    proc.stdio[3]?.on("error", () => {});
    proc.on("error", (err) => {
      this.lastError = this._sanitize(err.message);
      this._onExit(null, null);
    });
    proc.on("close", (code, signal) => this._onExit(code, signal));

    this.connectTimer = setTimeout(() => {
      if (this.state === "connecting") {
        this.lastError = "Connection timed out — check network and stream key";
        this._kill();
      }
    }, CONNECT_TIMEOUT_MS);
  }

  _onProgress(chunk) {
    for (const line of chunk.toString().split("\n")) {
      const eq = line.indexOf("=");
      if (eq < 0) continue;
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      // out_time_us/out_time_ms units differ across ffmpeg builds (some
      // emit ms, some µs under the ms key) — parse the canonical
      // out_time=HH:MM:SS.ffffff string instead.
      if (k === "out_time") {
        const m = /(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/.exec(v);
        if (m) {
          const sec =
            Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
          this.stats.outTimeSec = Math.round(sec);
        }
      } else if (k === "fps") {
        this.stats.fps = Math.round(Number(v) || 0);
      } else if (k === "bitrate") {
        this.stats.bitrateKbps = Math.round(Number(v) / 1000) || 0;
      } else if (k === "speed") {
        this.stats.speed = Number(v) || 1;
      }
      // First real output = handshake + encode succeeded → LIVE.
      if (this.state === "connecting" && this.stats.outTimeSec > 0) {
        this.liveAt = Date.now();
        this._setState("live");
      }
    }
    this.emit();
  }

  _onExit(code, signal) {
    if (!this.proc) return; // already handled (error+close double-fire)
    clearTimeout(this.connectTimer);
    clearTimeout(this.killTimer);
    clearInterval(this.audioKeepalive);
    this.audioKeepalive = null;
    this.proc = null;
    this.audioPipe = false;
    this.stats.videoStarted = false; // renderer tap gates on this — drop it now
    this._closeSource();

    if (this.stopRequested) {
      this.stopRequested = false;
      this.session = null; // drop the key from memory once fully stopped
      this._setState("offline");
      return;
    }
    if (this.state === "stopping") {
      this.session = null;
      this._setState("offline");
      return;
    }

    // Encoder initialization failure on a hardware pick (driver present at
    // probe time but the real session args rejected, GPU busy, etc.) —
    // drop to libx264 for the remaining attempts instead of retrying a
    // dead encoder. Bounded: happens at most once per start().
    if (
      !this.encoderFallbackUsed &&
      isHardwareEncoder(this.session?.cfg?.encoder) &&
      this.attempt < MAX_ATTEMPTS &&
      this.session &&
      this.stderrTail.some((l) =>
        /error while opening encoder|cannot load|error initializing|no capable devices|device creation failed|unknown encoder|avcodec_open2/i.test(l)
      )
    ) {
      this.encoderFallbackUsed = true;
      const bad = this.session.cfg.encoder;
      this.session.cfg = { ...this.session.cfg, encoder: "libx264" };
      this.encoderUsed = "libx264";
      this.encoderNote = `Encoder "${bad}" failed to initialize — fell back to Software (x264)`;
      this.lastError = "";
    }

    // Unexpected termination while connecting or live. Debug-level logs are
    // noisy — prefer an actual error line over shutdown chatter.
    const interesting = [...this.stderrTail].reverse();
    const tail =
      interesting.find((l) => /error|fail|denied|refused|reset|timed out/i.test(l)) ||
      interesting.find((l) => l && !l.startsWith("frame="));
    if (!this.lastError) {
      this.lastError = tail
        ? tail.slice(0, 300)
        : `FFmpeg exited unexpectedly (${signal || `code ${code}`})`;
    }
    if (this.attempt < MAX_ATTEMPTS) {
      this._setState("reconnecting");
      const delay = RETRY_DELAYS_MS[Math.min(this.attempt - 1, RETRY_DELAYS_MS.length - 1)];
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (!this.stopRequested && this.state === "reconnecting" && this.session) {
          this._spawn();
        }
      }, delay);
    } else {
      this.session = null;
      this._setState("error");
    }
  }

  _fail(message) {
    this.lastError = message;
    this._closeSource();
    if (this.attempt < MAX_ATTEMPTS && this.session) {
      this._setState("reconnecting");
      const delay = RETRY_DELAYS_MS[Math.min(this.attempt - 1, RETRY_DELAYS_MS.length - 1)];
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (!this.stopRequested && this.state === "reconnecting" && this.session) {
          this._spawn();
        }
      }, delay);
    } else {
      this.session = null;
      this._setState("error");
    }
  }

  _kill() {
    const p = this.proc;
    if (!p) return;
    try { p.kill("SIGTERM"); } catch { /* gone */ }
    this.killTimer = setTimeout(() => {
      try { p.kill("SIGKILL"); } catch { /* gone */ }
    }, KILL_GRACE_MS);
  }

  _writeStdin(buf) {
    const p = this.proc;
    if (!p || !p.stdin || p.stdin.destroyed) return false;
    // Bounded queue: the cap scales with the observed frame size (~4 frames
    // of buffering, clamped to [256 KB, 2 MB]). Past it we DROP the frame —
    // for live video a stale slide arriving seconds late is worse than a
    // gap, and an unbounded queue is how latency accumulates over long
    // sessions. A typical 1080p JPEG is ~300–500 KB, so the cap lands near
    // 1.2–2 MB ≈ 3–5 frames ≈ ~150 ms of slack.
    const frameBytes = this.source?.stats?.lastFrameBytes || 384 * 1024;
    const cap = Math.min(2 * 1024 * 1024, Math.max(256 * 1024, frameBytes * 4));
    if (p.stdin.writableLength > cap) {
      this.stats.framesDropped += 1;
      return false;
    }
    try {
      // write() returning false only means "kernel buffer full" — the
      // bytes are still queued for delivery, so the frame is NOT dropped.
      p.stdin.write(buf);
      if (!this.stats.videoStarted) {
        this.stats.videoStarted = true;
        this.emit(true); // wake the renderer's audio tap promptly
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Feed one chunk of program master audio (interleaved Float32 PCM stereo
   * 48 kHz, straight from the renderer's audio-bus tap) into ffmpeg's audio
   * stdin pipe. Fire-and-forget like the video pump: when ffmpeg falls
   * behind, chunks are dropped and counted rather than queued unboundedly —
   * a bounded gap beats unbounded latency for a live stream.
   */
  writeAudio(pcm) {
    if (!this.audioPipe) return;
    const s = this.proc?.stdio?.[3];
    if (!s || s.destroyed) return;
    const buf =
      pcm instanceof ArrayBuffer
        ? pcm
        : ArrayBuffer.isView(pcm)
          ? pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)
          : null;
    if (!buf || buf.byteLength === 0 || buf.byteLength > MAX_AUDIO_CHUNK_BYTES) return;
    if (s.writableLength > AUDIO_STDIN_CAP_BYTES) {
      this.stats.audioDropped += 1;
      return;
    }
    try {
      s.write(Buffer.from(buf));
      this.lastAudioAt = Date.now();
    } catch {
      /* EPIPE — ffmpeg already gone, _onExit will handle it */
    }
  }

  /**
   * Feed one silence chunk when the renderer's program tap isn't supplying
   * audio (bible on air, or a mid-stream stall). Keeps ffmpeg's -re audio
   * input from blocking the whole encode; same backpressure cap as
   * writeAudio.
   */
  _feedAudioKeepalive() {
    if (!this.audioPipe) return;
    const s = this.proc?.stdio?.[3];
    if (!s || s.destroyed) return;
    if (Date.now() - this.lastAudioAt <= AUDIO_STALL_MS) return;
    if (s.writableLength > AUDIO_STDIN_CAP_BYTES) {
      this.stats.audioDropped += 1;
      return;
    }
    try {
      s.write(AUDIO_SILENCE);
    } catch {
      /* EPIPE — ffmpeg already gone */
    }
  }

  _closeSource() {
    const s = this.source;
    this.source = null;
    if (s) {
      try { s.close?.(); } catch { /* ignore */ }
    }
  }

  /** Strip the stream key / ingest URL from any ffmpeg output. */
  _sanitize(line) {
    if (!line) return line;
    let out = line;
    const key = this.session?.key;
    if (key) out = out.split(key).join("***");
    out = out.replace(/rtmps?:\/\/\S+/gi, "rtmps://***");
    return out;
  }
}
