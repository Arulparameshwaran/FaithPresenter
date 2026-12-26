import { hwEncoderArgs } from "./encoders.js";

/**
 * Stream source definitions + FFmpeg argument builders for the YouTube Live
 * service. Pure module — no Electron imports — so it can be exercised in
 * plain Node for verification.
 *
 * Sources:
 *  - "testcard": lavfi test pattern + sine tone. Zero dependencies, always
 *    available — the Phase-1 connectivity test source.
 *  - "program":  MJPEG frames pumped from the independent streamLive
 *    program output (the hidden ?window=stream capture window) into
 *    ffmpeg's stdin (fd 0), plus the processed program master audio as
 *    interleaved Float32 PCM stereo 48 kHz on a second stdin pipe (fd 3),
 *    fed by the control window's audio bus over the stream:audio IPC.
 */

export const STREAM_SOURCES = ["testcard", "program"];

export const RESOLUTIONS = [
  { width: 1280, height: 720, label: "1280 × 720" },
  { width: 1920, height: 1080, label: "1920 × 1080" },
];

export const FPS_OPTIONS = [24, 25, 30, 50, 60];
export const VIDEO_BITRATES = [1500, 2000, 2500, 3000, 4000, 5000, 6000, 8000, 10000]; // kbps
export const AUDIO_BITRATES = [64, 96, 128, 160, 192, 256, 320]; // kbps
export const ENCODERS = [
  { id: "auto", label: "Auto (best available)" },
  { id: "libx264", label: "Software (x264)" },
  { id: "h264_qsv", label: "Intel Quick Sync (QSV)" },
  { id: "h264_videotoolbox", label: "Apple VideoToolbox" },
  { id: "h264_nvenc", label: "NVIDIA NVENC" },
  { id: "h264_amf", label: "AMD AMF" },
];

export const DEFAULT_STREAM_SETTINGS = {
  source: "testcard",
  width: 1280,
  height: 720,
  fps: 30,
  videoBitrate: 3000,
  audioBitrate: 128,
  encoder: "auto",
};

function pickInt(value, allowed, fallback, name) {
  if (value == null) return fallback;
  const n = Number(value);
  if (!allowed.includes(n)) {
    throw new Error(`Invalid ${name}: ${value}`);
  }
  return n;
}

/**
 * Validate + normalize renderer-supplied stream settings. Anything outside
 * the whitelists throws — the renderer can never inject arbitrary ffmpeg
 * arguments, paths, or URLs through this channel.
 */
export function sanitizeStreamSettings(raw = {}) {
  const src = raw.source == null ? DEFAULT_STREAM_SETTINGS.source : String(raw.source);
  if (!STREAM_SOURCES.includes(src)) {
    throw new Error(`Invalid stream source: ${src}`);
  }

  let width = DEFAULT_STREAM_SETTINGS.width;
  let height = DEFAULT_STREAM_SETTINGS.height;
  if (raw.width != null || raw.height != null) {
    const pair = RESOLUTIONS.find(
      (r) => r.width === Number(raw.width) && r.height === Number(raw.height)
    );
    if (!pair) throw new Error(`Unsupported resolution: ${raw.width}x${raw.height}`);
    width = pair.width;
    height = pair.height;
  }

  const fps = pickInt(raw.fps, FPS_OPTIONS, DEFAULT_STREAM_SETTINGS.fps, "frame rate");
  const videoBitrate = pickInt(
    raw.videoBitrate, VIDEO_BITRATES, DEFAULT_STREAM_SETTINGS.videoBitrate, "video bitrate"
  );
  const audioBitrate = pickInt(
    raw.audioBitrate, AUDIO_BITRATES, DEFAULT_STREAM_SETTINGS.audioBitrate, "audio bitrate"
  );
  const encoder = raw.encoder == null ? DEFAULT_STREAM_SETTINGS.encoder : String(raw.encoder);
  // "auto" is a request, not a codec — StreamService resolves it to a
  // concrete encoder (probe-verified hardware or libx264) before spawn.
  if (encoder !== "auto" && !ENCODERS.some((e) => e.id === encoder)) {
    throw new Error(`Invalid encoder: ${encoder}`);
  }

  return { source: src, width, height, fps, videoBitrate, audioBitrate, encoder };
}

/** Default YouTube Live RTMPS ingest server (key appended at spawn time). */
export const DEFAULT_INGEST_URL = "rtmps://a.rtmps.youtube.com/live2";

// YouTube's plain-RTMP ingest hosts are not valid RTMPS endpoints. When a
// user pastes either the legacy rtmp:// URL or manually upgrades only the
// scheme, map the hostname to the matching encrypted ingest host.
const YOUTUBE_RTMP_TO_RTMPS_HOSTS = {
  "a.rtmp.youtube.com": "a.rtmps.youtube.com",
  "b.rtmp.youtube.com": "b.rtmps.youtube.com",
};

/**
 * Validate + normalize a user-supplied ingest server URL. `rtmp://` input is
 * accepted but always upgraded to `rtmps://` — the stream must never go out
 * unencrypted. Query/fragment/userinfo are stripped. `fallback` is used when
 * `input` is empty. Returns "" when a non-empty input is not an rtmp(s) URL.
 */
export function normalizeIngestUrl(input, fallback = DEFAULT_INGEST_URL) {
  const raw = (input ?? "").toString().trim();
  const base = raw || fallback;
  if (!base) return "";
  let u;
  try {
    u = new URL(base.includes("://") ? base : `rtmps://${base}`);
  } catch {
    return "";
  }
  if (u.protocol === "rtmp:") u.protocol = "rtmps:";
  if (u.protocol !== "rtmps:") return "";
  const rtmpsHost = YOUTUBE_RTMP_TO_RTMPS_HOSTS[u.hostname];
  if (rtmpsHost) u.hostname = rtmpsHost;
  u.username = "";
  u.password = "";
  u.search = "";
  u.hash = "";
  const out = u.toString().replace(/\/+$/, "");
  return out.length <= 300 ? out : "";
}

/** Input args for the lavfi test pattern + tone source. */
export function testcardInputArgs(cfg) {
  return [
    "-re",
    "-f", "lavfi",
    "-i", `testsrc2=size=${cfg.width}x${cfg.height}:rate=${cfg.fps}`,
    "-re",
    "-f", "lavfi",
    "-i", "sine=frequency=440:sample_rate=48000,volume=0.15",
  ];
}

/**
 * Pump rendered program frames into the returned handle. `capture` is
 * supplied by the main process:
 *   ensure()  — async; guarantees a webContents to capture (creates the
 *               hidden fallback window when no display exists)
 *   get()     — current WebContents (the hidden streamLive capture window)
 *   write(b)  — sink for JPEG bytes (ffmpeg stdin); returns false on
 *               backpressure so frames can be dropped instead of queuing
 *               unboundedly.
 * Returns { args, stdin:"frames", audio:true, close() }.
 */
export async function createProgramSource(cfg, capture) {
  // The capture target may be sized to the stream resolution so frames
  // arrive at native size instead of being upscaled from 720p.
  await capture.ensure?.(cfg);
  const pump = startFramePump(cfg, capture);
  return {
    args: [
      "-thread_queue_size", "1024",
      "-f", "image2pipe",
      "-framerate", String(cfg.fps),
      "-use_wallclock_as_timestamps", "1",
      "-i", "pipe:0",
      // Program master audio: raw interleaved Float32 PCM, stereo 48 kHz,
      // written to ffmpeg's third stdin pipe by StreamService.writeAudio.
      // -re paces reads to realtime (natural backpressure on the pipe).
      // Timestamps stay on the demuxer's continuous sample clock — raw PCM
      // has no per-packet pts, and -use_wallclock_as_timestamps on this
      // input stamps burst pipe reads identically, producing backward DTS
      // and dropped AAC frames. A/V alignment instead comes from the
      // renderer gating its tap to the first video frame (stats.
      // videoStarted), so both streams' first media are captured within
      // ~one audio quantum of each other; the muxer normalizes each
      // input's start to zero.
      "-re",
      "-thread_queue_size", "1024",
      "-f", "f32le",
      "-ar", "48000",
      "-ac", "2",
      "-i", "pipe:3",
    ],
    stdin: "frames",
    audio: true,
    close: pump.stop,
    stats: pump.stats, // live counters — read by StreamService for status
  };
}

/**
 * Frame pump metrics. `reused` counts slots where the paint serial was
 * unchanged and the previous JPEG was resent — static slides cost zero
 * encode CPU while keeping the output frame cadence (and wallclock
 * timestamps) identical. `encodeMs` accumulates NativeImage→JPEG time so
 * diagnostics can show real per-frame cost.
 */
function startFramePump(cfg, capture) {
  const period = 1000 / cfg.fps;
  const stats = {
    slots: 0,
    captured: 0,   // frames that went through resize+JPEG encode
    reused: 0,     // unchanged frames — previous JPEG resent
    skipped: 0,    // slots dropped because a capture was still in flight
    noFrame: 0,    // capture returned nothing in time
    encodeMs: 0,
    lastFrameBytes: 0,
  };
  let stopped = false;
  let busy = false;
  let timer = null;
  // Dedup state: identical paint serial ⇒ identical pixels ⇒ identical
  // JPEG. `lastWc` guards against a recreated capture window restarting
  // its serial at 1 and colliding with a stale JPEG from the old window.
  let lastWc = null;
  let lastSerial = null;
  let lastJpeg = null;

  function emit(jpeg) {
    // write() === false only means "kernel buffer full, drain later" — the
    // bytes are still queued. Real drops happen inside the service's
    // bounded-queue cap, which it counts itself.
    capture.write(jpeg);
  }

  async function tick() {
    if (stopped) return;
    timer = setTimeout(tick, period);
    stats.slots += 1;
    if (busy) {
      stats.skipped += 1;
      return; // previous capture still in flight — drop this slot
    }
    const wc = capture.get();
    if (!wc || wc.isDestroyed()) return;
    busy = true;
    try {
      // capture.frameMeta serves offscreen 'paint' images plus a serial
      // that changes only when pixels change; capture.frame/capturePage
      // are the fallbacks (serial null → every frame encodes, as before).
      const meta = capture.frameMeta
        ? await capture.frameMeta(wc)
        : { image: capture.frame ? await capture.frame(wc) : await wc.capturePage(), serial: null };
      const img = meta?.image;
      if (stopped || !img) {
        stats.noFrame += 1;
        return;
      }
      if (
        wc === lastWc &&
        meta.serial != null &&
        meta.serial === lastSerial &&
        lastJpeg
      ) {
        stats.reused += 1;
        emit(lastJpeg);
        return;
      }
      const t0 = performance.now();
      const s = img.getSize();
      const sized =
        s.width === cfg.width && s.height === cfg.height
          ? img
          : img.resize({ width: cfg.width, height: cfg.height });
      const jpeg = sized.toJPEG(80);
      stats.encodeMs += performance.now() - t0;
      stats.captured += 1;
      stats.lastFrameBytes = jpeg.length;
      lastJpeg = jpeg;
      lastWc = wc;
      lastSerial = meta.serial;
      emit(jpeg);
    } catch {
      // window destroyed mid-capture — skip frame
    } finally {
      busy = false;
    }
  }

  tick();
  return {
    stats,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * Encoder + muxer tail args. `url` is the full RTMPS ingest URL (contains
 * the stream key — constructed in the main process only, never logged).
 */
export function encoderOutputArgs(cfg, url) {
  const vb = `${cfg.videoBitrate}k`;
  const buf = `${cfg.videoBitrate * 2}k`;
  const gop = String(cfg.fps * 2);
  const hw = hwEncoderArgs(cfg.encoder, { bitrateKbps: cfg.videoBitrate, fps: cfg.fps });
  const video = hw || (cfg.encoder === "h264_qsv"
      ? [
          "-c:v", "h264_qsv",
          "-preset", "veryfast",
          "-b:v", vb,
          "-maxrate", vb,
          "-bufsize", buf,
          "-g", gop,
          "-pix_fmt", "nv12",
        ]
      : [
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-tune", "zerolatency",
          // No B-frames: they add encoder reordering delay for zero benefit
          // on a live ingest feed.
          "-bf", "0",
          "-b:v", vb,
          "-maxrate", vb,
          "-bufsize", buf,
          "-g", gop,
          "-keyint_min", String(cfg.fps),
          "-pix_fmt", "yuv420p",
          "-profile:v", "high",
        ]);
  return [
    ...video,
    // No -vf scale/pad: every input already produces exactly cfg.width ×
    // cfg.height frames (the pump resizes to size; testsrc2 generates at
    // size), so the filter was a per-frame no-op copy. Both targets and
    // the capture window are 16:9, so aspect handling is unchanged.
    "-c:a", "aac",
    "-b:a", `${cfg.audioBitrate}k`,
    "-ar", "48000",
    "-ac", "2",
    "-f", "flv",
    url,
  ];
}
