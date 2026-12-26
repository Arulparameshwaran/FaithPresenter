/**
 * Hardware encoder helpers shared by StreamService and RecordingService.
 * Pure module — no Electron imports — so it stays Node-testable.
 *
 * Encoder availability is detected by probing `ffmpeg -encoders` (see
 * ffmpeg.js); these helpers only build the argument fragments. libx264 and
 * h264_qsv keep their existing per-module arg shapes — the helpers below
 * cover the additional hardware encoders (VideoToolbox, NVENC, AMF).
 */

/** Encoder ids understood by the arg builders (whitelist for IPC too). */
export const ENCODER_IDS = [
  "libx264",
  "h264_qsv",
  "h264_videotoolbox",
  "h264_nvenc",
  "h264_amf",
];

export function isKnownEncoder(id) {
  return ENCODER_IDS.includes(id);
}

/** True for hardware encoders — these get the generic early-failure
 *  fallback to libx264 in RecordingService. */
export function isHardwareEncoder(id) {
  return !!id && id !== "libx264";
}

/**
 * Arg fragment (`-c:v` …) for a hardware encoder. `bitrateKbps` is the
 * video bitrate; `fps` drives the GOP (2 s) where the encoder supports it.
 * Returns null for libx264/qsv — those keep their bespoke arg shapes.
 */
export function hwEncoderArgs(encoder, { bitrateKbps, fps }) {
  const vb = `${bitrateKbps}k`;
  const buf = `${bitrateKbps * 2}k`;
  const gop = String(Math.round(fps * 2));
  switch (encoder) {
    case "h264_videotoolbox":
      // macOS VideoToolbox — bitrate-only; it manages its own rate control.
      return ["-c:v", "h264_videotoolbox", "-b:v", vb];
    case "h264_nvenc":
      // NVIDIA NVENC (Windows/Linux). No preset: preset names changed
      // across ffmpeg versions; defaults are fine for live.
      return [
        "-c:v", "h264_nvenc",
        "-bf", "0",
        "-b:v", vb,
        "-maxrate", vb,
        "-bufsize", buf,
        "-g", gop,
        "-pix_fmt", "yuv420p",
      ];
    case "h264_amf":
      // AMD AMF (Windows/Linux).
      return [
        "-c:v", "h264_amf",
        "-bf", "0",
        "-b:v", vb,
        "-maxrate", vb,
        "-bufsize", buf,
        "-g", gop,
        "-pix_fmt", "yuv420p",
      ];
    default:
      return null;
  }
}

/**
 * Ordered hardware-encoder preference per platform. First entry present in
 * the ffmpeg build's encoder list wins; callers fall back to libx264.
 * VAAPI is intentionally absent — it needs -vaapi_device plumbing that
 * varies per distro and is better handled as a dedicated follow-up.
 */
export function hardwareEncoderPreference() {
  switch (process.platform) {
    case "darwin":
      return ["h264_videotoolbox"];
    case "win32":
      return ["h264_nvenc", "h264_qsv", "h264_amf"];
    default:
      return ["h264_qsv", "h264_nvenc", "h264_amf"];
  }
}

/** First preferred hardware encoder present in `encoders` (a Set/array of
 *  names from `ffmpeg -encoders`), or null. */
export function pickHardwareEncoder(encoders) {
  const have = encoders instanceof Set ? encoders : new Set(encoders || []);
  for (const id of hardwareEncoderPreference()) {
    if (have.has(id)) return id;
  }
  return null;
}
