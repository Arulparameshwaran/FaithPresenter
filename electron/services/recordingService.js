import { spawn } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  renameSync,
  statSync,
  statfsSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { app, dialog } from "electron";
import {
  DEFAULT_RECORDING_SETTINGS,
  RECORDING_SOURCES,
  recordingInputArgs,
  recordingOutputArgs,
  sanitizeRecordingSettings,
  VIDEO_QUALITIES,
} from "./recordingConfig.js";
import { activeElapsedMs, finishActiveSegment } from "./recordingTiming.js";

const MIN_FREE_BYTES = 100 * 1024 * 1024;
const MAX_AUDIO_CHUNK_BYTES = 256 * 1024;
const KILL_GRACE_MS = 4000;
const PROBE_TIMEOUT_MS = 5000;
// The program audio input is `-re`-paced raw PCM on pipe:3 — if the
// renderer tap stops (or never starts mid-recording), ffmpeg's read
// blocks and the whole encode stalls. Keep the pipe fed with digital
// silence whenever real chunks stop arriving (same guard as StreamService).
const AUDIO_KEEPALIVE_MS = 85; // ~one 4096-frame chunk @ 48 kHz
const AUDIO_SILENCE = Buffer.alloc(4096 * 2 * 4);
const AUDIO_STALL_MS = 1000;
const AUDIO_STDIN_CAP_BYTES = 1024 * 1024;

function appDataFile(name) {
  return path.join(app.getPath("userData"), name);
}

function findExecutable(candidate) {
  try {
    accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function probeProcess(executable, args, timeout = PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let child;
    let output = "";
    let settled = false;
    let timer;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child && !child.killed) child.kill();
      resolve(value);
    };
    try {
      child = spawn(executable, args, { stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      finish("");
      return;
    }
    timer = setTimeout(() => finish(""), timeout);
    child.on("error", () => finish(""));
    child.stdout?.on("data", (chunk) => {
      output += chunk.toString();
      if (output.length > 2_000_000) finish(output);
    });
    child.on("close", () => finish(output));
  });
}

async function discoverFfmpeg() {
  const candidates = [
    process.env.FFMPEG_PATH,
    ...(process.platform === "win32" ? [] : ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg"]),
    ...(process.env.PATH || "").split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg")),
  ].filter(Boolean);
  for (const candidate of new Set(candidates)) {
    if (!findExecutable(candidate)) continue;
    const version = await probeProcess(candidate, ["-hide_banner", "-version"]);
    const match = /ffmpeg version (\S+)/.exec(version);
    if (!match) continue;
    const encoders = await probeProcess(candidate, ["-hide_banner", "-encoders"]);
    return { path: candidate, version: match[1], qsvDetected: /h264_qsv/.test(encoders) };
  }
  return null;
}

function timestampName(date = new Date()) {
  const two = (v) => String(v).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}_${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
}

function makeUniquePath(folder, settings) {
  const extension = settings.mode === "audioOnly" ? "mp3" : settings.container;
  const base = `FaithPresenter_${settings.source}_${timestampName()}`;
  for (let index = 0; index < 10000; index++) {
    const name = `${base}${index ? `_${index}` : ""}.${extension}`;
    const target = path.join(folder, name);
    try {
      const fd = openSync(target, "wx", 0o600);
      closeSync(fd);
      return target;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
  throw new Error("Could not allocate a unique recording filename");
}

function freeSpace(folder) {
  const stats = statfsSync(folder);
  return Number(stats.bavail) * Number(stats.bsize);
}

function safeHistoryEntry(entry) {
  const filePath = entry.filePath || entry.outputPath;
  return {
    id: entry.id,
    filePath,
    fileName: path.basename(filePath || ""),
    source: entry.source,
    mode: entry.mode,
    container: entry.container,
    displayId: entry.settings?.displayId || null,
    createdAt: entry.createdAt,
    durationSec: entry.durationSec,
    sizeBytes: entry.sizeBytes,
  };
}

export class RecordingService {
  constructor({ onStatus, capture, defaultFolder }) {
    this.onStatus = onStatus || (() => {});
    this.capture = capture;
    this.folder = defaultFolder || app.getPath("videos");
    this.state = "offline";
    this.proc = null;
    this.encoder = null;
    this.ffmpeg = { checking: true, available: false, qsvDetected: false };
    this.lastError = "";
    this.recording = null;
    this.framePumpTimer = null;
    this.frameBusy = false;
    this.frameBlocked = false;
    this.captureUnavailableSince = 0;
    this.framePumpGeneration = 0;
    this.audioDropped = 0;
    this.startedAt = 0;
    this.lastAudioAt = 0;
    this.audioKeepalive = null;
    this.stopTimer = null;
    this.stopPromise = null;
    this.statusTimer = null;
    this.history = this.loadHistory();
    this.settings = { ...DEFAULT_RECORDING_SETTINGS };
    discoverFfmpeg().then((found) => {
      this.ffmpeg = found
        ? { available: true, path: found.path, version: found.version, qsvDetected: found.qsvDetected }
        : { available: false, qsvDetected: false, error: "FFmpeg executable not found on PATH" };
      this.emit();
    });
  }

  loadHistory() {
    try {
      const rows = JSON.parse(readFileSync(appDataFile("recording-history.json"), "utf8"));
      return Array.isArray(rows)
        ? rows.filter((row) => row && typeof (row.filePath || row.outputPath) === "string")
        : [];
    } catch (err) {
      if (err.code !== "ENOENT") console.error("Could not read recording history:", err.message);
      return [];
    }
  }

  saveHistory() {
    const file = appDataFile("recording-history.json");
    const temp = `${file}.tmp`;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(temp, JSON.stringify(this.history.slice(0, 100)), { mode: 0o600 });
    renameSync(temp, file);
  }

  getStatus() {
    const current = this.recording;
    const elapsedMs = activeElapsedMs(current, this.state);
    return {
      state: this.state,
      lastError: this.lastError,
      folder: this.folder,
      settings: { ...this.settings },
      ffmpeg: { ...this.ffmpeg },
      encoder: this.encoder,
      audioDropped: this.audioDropped,
      startedAt: this.startedAt || null,
      elapsedMs,
      elapsedSec: Math.floor(elapsedMs / 1000),
      outputPath: current?.outputPath || null,
      source: current?.settings.source || null,
      mode: current?.settings.mode || null,
      audioAvailable: current?.audioAvailable ?? null,
      audioScope: current?.audioScope || null,
      canPause: process.platform !== "win32" && ["recording", "paused"].includes(this.state),
      history: this.history.map(safeHistoryEntry),
    };
  }

  emit() {
    this.onStatus(this.getStatus());
  }

  startStatusTimer() {
    this.stopStatusTimer();
    this.statusTimer = setInterval(() => this.emit(), 1000);
    this.statusTimer.unref?.();
  }

  stopStatusTimer() {
    clearInterval(this.statusTimer);
    this.statusTimer = null;
  }

  getSources() {
    return {
      sources: RECORDING_SOURCES.map((id) => ({
        id,
        label: id === "display" ? "Display" : id === "localLive" ? "Local Live" : "Stream Live",
      })),
      displays: this.capture.displays(),
      ffmpeg: { ...this.ffmpeg },
      status: this.getStatus(),
    };
  }

  async chooseFolder(parent) {
    const { canceled, filePaths } = await dialog.showOpenDialog(parent, {
      title: "Choose recording folder",
      defaultPath: this.folder,
      properties: ["openDirectory", "createDirectory"],
    });
    if (canceled || !filePaths[0]) return this.getStatus();
    const folder = path.resolve(filePaths[0]);
    mkdirSync(folder, { recursive: true });
    if (!statSync(folder).isDirectory()) throw new Error("The selected recording location is not a folder");
    fsyncFolder(folder);
    this.folder = folder;
    this.emit();
    return this.getStatus();
  }

  refreshAudio() {
    if (!this.recording) return;
    const source = this.capture.validate(this.recording.settings);
    const scope = source?.comp || null;
    const available = !!source?.audioAvailable;
    if (scope === this.recording.audioScope && available === this.recording.audioAvailable) return;
    this.recording.audioScope = scope;
    this.recording.audioAvailable = available;
    this.emit();
  }

  async start(raw = {}) {
    if (
      this.state !== "offline" &&
      !(this.state === "error" && !this.proc)
    ) throw new Error("A recording is already active");
    if (this.ffmpeg.checking) throw new Error("Still checking for FFmpeg — try again in a moment");
    if (!this.ffmpeg.available) throw new Error(`FFmpeg unavailable${this.ffmpeg.error ? `: ${this.ffmpeg.error}` : ""}`);
    const settings = sanitizeRecordingSettings({ ...this.settings, ...raw });
    const source = this.capture.validate(settings);
    if (!source) throw new Error("The selected recording source is no longer available");
    // No active program audio is NOT fatal: the keepalive feeds silence so
    // the -re audio input can't stall the encode, and refreshAudio + the
    // renderer tap pick the audio up automatically once it appears.
    mkdirSync(this.folder, { recursive: true });
    if (freeSpace(this.folder) < MIN_FREE_BYTES) throw new Error("Not enough free disk space to start recording");

    await this.capture.ensure(settings);
    const outputPath = makeUniquePath(this.folder, settings);
    this.settings = settings;
    this.lastError = "";
    this.audioDropped = 0;
    this.stopPromise = null;
    this.captureUnavailableSince = 0;
    this.encoder = settings.mode === "audioVideo" && this.ffmpeg.qsvDetected ? "h264_qsv" : "libx264";
    this.recording = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      settings,
      outputPath,
      audioAvailable: source.audioAvailable,
      audioScope: source.comp,
      openedAt: Date.now(),
      activeElapsedMs: 0,
      activeSegmentStartedAt: null,
      frameCount: 0,
      fallbackUsed: false,
    };
    try {
      try {
        await this.spawnEncoder();
      } catch (err) {
        if (this.encoder !== "h264_qsv" || this.recording.fallbackUsed) throw err;
        this.recording.fallbackUsed = true;
        this.encoder = "libx264";
        this.lastError = "";
        await this.spawnEncoder();
      }
    } catch (err) {
      this.removeIncomplete(outputPath);
      this.capture.release(settings);
      this.stopStatusTimer();
      this.recording = null;
      this.startedAt = 0;
      this.state = "error";
      this.lastError = err.message;
      this.emit();
      throw err;
    }
    this.state = "recording";
    this.startedAt = Date.now();
    this.recording.activeSegmentStartedAt = this.startedAt;
    this.startStatusTimer();
    this.startFramePump();
    this.emit();
    return this.getStatus();
  }

  async spawnEncoder() {
    const cfg = this.recording.settings;
    const stdio = cfg.mode === "audioVideo"
      ? ["pipe", "ignore", "pipe", "pipe"]
      : ["ignore", "ignore", "pipe", "pipe"];
    const args = [
      "-hide_banner",
      "-loglevel", "error",
      ...(cfg.mode === "audioVideo" ? ["-thread_queue_size", "64"] : []),
      ...recordingInputArgs(cfg),
      ...recordingOutputArgs(cfg, this.recording.outputPath, this.encoder),
    ];
    const child = spawn(this.ffmpeg.path, args, { stdio, windowsHide: true });
    this.proc = child;
    this.lastAudioAt = 0;
    clearInterval(this.audioKeepalive);
    this.audioKeepalive = setInterval(() => this._feedAudioKeepalive(), AUDIO_KEEPALIVE_MS);
    this.audioKeepalive.unref?.();
    child.stderr.on("data", (chunk) => {
      const message = chunk.toString().trim();
      if (message) {
        this.lastError = message.slice(-1000);
        if (/No space left on device|disk full|I\/O error/i.test(message)) {
          this.fail(new Error(`Recording disk error: ${message.slice(-500)}`));
          return;
        }
        this.emit();
      }
    });
    child.stdin?.on("drain", () => { this.frameBlocked = false; });
    child.stdio[3]?.on("drain", () => {});
    // fd 3 (program PCM audio) needs the same EPIPE guard as stdin — a
    // write racing ffmpeg's exit otherwise crashes the main process.
    child.stdio[3]?.on("error", () => {});
    await new Promise((resolve, reject) => {
      let spawnFinished = false;
      child.once("spawn", () => {
        spawnFinished = true;
        resolve();
      });
      child.once("error", (err) => {
        if (!spawnFinished) reject(err);
        else this.fail(err);
      });
      child.once("close", (code, signal) => {
        if (!spawnFinished) {
          reject(new Error(`FFmpeg exited before recording started (${code ?? signal ?? "unknown"})`));
          return;
        }
        this.onProcessClose(code, signal, child);
      });
    });
  }

  startFramePump() {
    this.stopFramePump();
    const settings = this.recording.settings;
    if (settings.mode !== "audioVideo") return;
    const fps = VIDEO_QUALITIES[settings.quality].fps;
    const generation = this.framePumpGeneration;
    const tick = async () => {
      if (generation !== this.framePumpGeneration) return;
      this.framePumpTimer = null;
      if (this.state !== "recording" || this.frameBusy || this.frameBlocked) return this.scheduleFrame(fps, tick, generation);
      const webContents = this.capture.get(settings);
      if (!webContents || webContents.isDestroyed()) {
        if (!this.captureUnavailableSince) this.captureUnavailableSince = Date.now();
        if (Date.now() - this.captureUnavailableSince >= 5000) {
          this.fail(new Error(`The ${settings.source} capture window is unavailable`));
          return;
        }
        return this.scheduleFrame(fps, tick, generation);
      }
      this.captureUnavailableSince = 0;
      this.frameBusy = true;
      try {
        // capture.frame serves offscreen 'paint' images when provided —
        // capturePage() on offscreen contents can hang and stall the pump.
        const image = this.capture.frame
          ? await this.capture.frame(webContents)
          : await webContents.capturePage();
        if (this.state !== "recording" || !this.proc?.stdin?.writable || !image) return;
        const frame = image.toJPEG(85);
        const accepted = this.proc.stdin.write(frame);
        this.recording.frameCount++;
        if (!accepted) this.frameBlocked = true;
      } catch (err) {
        const current = this.capture.get(settings);
        if (this.state === "recording" && (!current || current.isDestroyed() || current !== webContents)) {
          this.captureUnavailableSince = Date.now();
        } else if (this.state === "recording") {
          this.fail(new Error(`Could not capture recording frame: ${err.message}`));
        }
      } finally {
        this.frameBusy = false;
        this.scheduleFrame(fps, tick, generation);
      }
    };
    this.scheduleFrame(fps, tick, generation);
  }

  scheduleFrame(fps, callback, generation) {
    if (this.state !== "recording" || generation !== this.framePumpGeneration) return;
    this.framePumpTimer = setTimeout(callback, 1000 / fps);
  }

  stopFramePump() {
    this.framePumpGeneration++;
    clearTimeout(this.framePumpTimer);
    this.framePumpTimer = null;
    this.frameBlocked = false;
  }

  writeAudio(payload) {
    if (this.state !== "recording" || !this.proc?.stdio?.[3]?.writable) return;
    let chunk;
    if (Buffer.isBuffer(payload)) chunk = payload;
    else if (payload instanceof ArrayBuffer) chunk = Buffer.from(payload);
    else if (ArrayBuffer.isView(payload)) chunk = Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
    else return;
    if (!chunk.byteLength || chunk.byteLength > MAX_AUDIO_CHUNK_BYTES) {
      this.audioDropped++;
      return;
    }
    if (this.proc.stdio[3].writableLength + chunk.byteLength > AUDIO_STDIN_CAP_BYTES) {
      this.audioDropped++;
      return;
    }
    this.proc.stdio[3].write(chunk);
    this.lastAudioAt = Date.now();
  }

  /**
   * Feed one silence chunk when the renderer's recording tap isn't
   * supplying audio. Keeps ffmpeg's -re audio input from blocking the
   * whole encode; same backpressure cap as writeAudio.
   */
  _feedAudioKeepalive() {
    if (!this.proc?.stdio?.[3] || this.state !== "recording") {
      if (!this.proc) {
        clearInterval(this.audioKeepalive);
        this.audioKeepalive = null;
      }
      return;
    }
    const s = this.proc.stdio[3];
    if (s.destroyed) return;
    if (Date.now() - this.lastAudioAt <= AUDIO_STALL_MS) return;
    if (s.writableLength > AUDIO_STDIN_CAP_BYTES) {
      this.audioDropped += 1;
      return;
    }
    try {
      s.write(AUDIO_SILENCE);
    } catch {
      /* EPIPE — ffmpeg already gone */
    }
  }

  pause() {
    if (process.platform === "win32") throw new Error("Pausing FFmpeg recordings is not supported on Windows");
    if (this.state !== "recording" || !this.proc) throw new Error("No active recording to pause");
    if (!this.proc.kill("SIGSTOP")) throw new Error("Could not pause the recording process");
    finishActiveSegment(this.recording);
    this.stopStatusTimer();
    this.stopFramePump();
    this.state = "paused";
    this.emit();
    return this.getStatus();
  }

  resume() {
    if (process.platform === "win32") throw new Error("Pausing FFmpeg recordings is not supported on Windows");
    if (this.state !== "paused" || !this.proc) throw new Error("No paused recording to resume");
    if (!this.proc.kill("SIGCONT")) throw new Error("Could not resume the recording process");
    this.state = "recording";
    this.recording.activeSegmentStartedAt = Date.now();
    this.startStatusTimer();
    this.startFramePump();
    this.emit();
    return this.getStatus();
  }

  async stop() {
    if (this.state === "offline" || (this.state === "error" && !this.proc)) return this.getStatus();
    if (this.state === "stopping") return this.stopPromise || this.getStatus();
    if (this.state === "paused" && process.platform !== "win32") this.proc?.kill("SIGCONT");
    finishActiveSegment(this.recording);
    this.stopStatusTimer();
    this.state = "stopping";
    this.stopFramePump();
    this.capture.release(this.recording?.settings);
    const child = this.proc;
    if (!child) {
      this.state = "error";
      this.lastError = "FFmpeg process disappeared before recording could be finalized";
      this.emit();
      return this.getStatus();
    }
    this.stopPromise = new Promise((resolve) => {
      const finish = () => {
        clearTimeout(this.stopTimer);
        this.stopTimer = null;
        resolve(this.getStatus());
      };
      child.once("close", finish);
      child.stdin?.end();
      child.stdio[3]?.end();
      this.stopTimer = setTimeout(() => {
        if (child.exitCode == null) child.kill("SIGTERM");
        const killTimer = setTimeout(() => {
          if (child.exitCode == null) child.kill("SIGKILL");
        }, KILL_GRACE_MS);
        killTimer.unref?.();
      }, 3000);
      this.stopTimer.unref?.();
    });
    this.emit();
    return this.stopPromise;
  }

  onProcessClose(code, signal, child) {
    if (child !== this.proc) return;
    this.proc = null;
    clearInterval(this.audioKeepalive);
    this.audioKeepalive = null;
    if (
      code !== 0 &&
      this.encoder === "h264_qsv" &&
      this.recording &&
      !this.recording.fallbackUsed &&
      this.state === "recording" &&
      this.recording.frameCount < 90
    ) {
      this.stopFramePump();
      this.recording.fallbackUsed = true;
      this.encoder = "libx264";
      this.lastError = "";
      this.spawnEncoder()
        .then(() => {
          this.state = "recording";
          this.startFramePump();
          this.emit();
        })
        .catch((err) => this.fail(new Error(`Quick Sync failed and software encoding could not start: ${err.message}`)));
      return;
    }
    this.stopFramePump();
    finishActiveSegment(this.recording);
    this.stopStatusTimer();
    this.capture.release(this.recording?.settings);
    if (code === 0 && this.recording) {
      try {
        const stat = statSync(this.recording.outputPath);
        if (stat.size <= 0) throw new Error("FFmpeg finalized an empty recording");
        const entry = {
          ...this.recording,
          filePath: this.recording.outputPath,
          createdAt: this.recording.openedAt,
          durationSec: Math.floor(activeElapsedMs(this.recording, this.state) / 1000),
          sizeBytes: stat.size,
        };
        this.history.unshift(entry);
        this.saveHistory();
        this.lastError = "";
        this.state = "offline";
      } catch (err) {
        this.removeIncomplete(this.recording.outputPath);
        this.state = "error";
        this.lastError = `Recording could not be confirmed or saved to history: ${err.message}`;
      }
    } else if (this.state !== "stopping") {
      this.removeIncomplete(this.recording?.outputPath);
      this.state = "error";
      this.lastError ||= `FFmpeg stopped unexpectedly (${code ?? signal ?? "unknown"})`;
    } else {
      this.removeIncomplete(this.recording?.outputPath);
      this.state = "error";
      this.lastError ||= `FFmpeg could not finalize the recording (${code ?? signal ?? "unknown"})`;
    }
    this.recording = null;
    this.startedAt = 0;
    this.emit();
  }

  fail(error) {
    this.lastError = error?.message || "Recording failed";
    finishActiveSegment(this.recording);
    this.stopStatusTimer();
    this.state = "error";
    this.stopFramePump();
    this.capture.release(this.recording?.settings);
    if (this.proc && this.proc.exitCode == null) this.proc.kill("SIGTERM");
    this.emit();
  }

  removeIncomplete(file) {
    try { if (existsSync(file)) unlinkSync(file); } catch (err) {
      console.error("Could not remove incomplete recording:", err.message);
    }
  }

  async shutdown() {
    if (this.proc) await this.stop();
    this.capture.release(this.recording?.settings);
  }
}

function fsyncFolder(folder) {
  try {
    if (freeSpace(folder) < MIN_FREE_BYTES) throw new Error("The selected folder has less than 100 MB free");
  } catch (err) {
    if (err.code !== "ENOSYS" && err.code !== "ENOTSUP" && err.code !== "EINVAL") throw err;
  }
}
