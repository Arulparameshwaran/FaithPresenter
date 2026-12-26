import { hwEncoderArgs } from "./encoders.js";

export const RECORDING_SOURCES = ["display", "localLive", "streamLive"];
export const RECORDING_MODES = ["audioVideo", "audioOnly"];
export const VIDEO_CONTAINERS = ["mkv", "mp4"];
export const VIDEO_QUALITIES = {
  low: { width: 854, height: 480, fps: 30, videoBitrate: 1800 },
  medium: { width: 1280, height: 720, fps: 30, videoBitrate: 3500 },
  high: { width: 1920, height: 1080, fps: 30, videoBitrate: 6000 },
};
export const RECORDING_AUDIO_BITRATES = [128, 192, 320];

export const DEFAULT_RECORDING_SETTINGS = Object.freeze({
  source: "localLive",
  mode: "audioVideo",
  container: "mkv",
  quality: "medium",
  audioBitrate: 192,
});

export function sanitizeRecordingSettings(raw = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid recording settings");
  }
  const source = raw.source == null ? DEFAULT_RECORDING_SETTINGS.source : String(raw.source);
  if (!RECORDING_SOURCES.includes(source)) throw new Error(`Invalid recording source: ${source}`);

  const mode = raw.mode == null ? DEFAULT_RECORDING_SETTINGS.mode : String(raw.mode);
  if (!RECORDING_MODES.includes(mode)) throw new Error(`Invalid recording mode: ${mode}`);

  const quality = raw.quality == null ? DEFAULT_RECORDING_SETTINGS.quality : String(raw.quality);
  if (!Object.hasOwn(VIDEO_QUALITIES, quality)) throw new Error(`Invalid recording quality: ${quality}`);

  const container =
    raw.container == null ? DEFAULT_RECORDING_SETTINGS.container : String(raw.container).toLowerCase();
  if (mode === "audioVideo" && !VIDEO_CONTAINERS.includes(container)) {
    throw new Error(`Invalid recording container: ${container}`);
  }

  const audioBitrate =
    raw.audioBitrate == null ? DEFAULT_RECORDING_SETTINGS.audioBitrate : Number(raw.audioBitrate);
  if (!RECORDING_AUDIO_BITRATES.includes(audioBitrate)) {
    throw new Error(`Invalid recording audio bitrate: ${raw.audioBitrate}`);
  }

  const displayId =
    raw.displayId == null ? "" : String(raw.displayId);
  if (source === "display" && !/^\d{1,20}$/.test(displayId)) {
    throw new Error("Choose a valid physical display");
  }
  return {
    source,
    mode,
    container: mode === "audioOnly" ? "mp3" : container,
    quality,
    audioBitrate,
    ...(source === "display" ? { displayId } : {}),
  };
}

export function recordingInputArgs(settings) {
  const args = [];
  if (settings.mode === "audioVideo") {
    const quality = VIDEO_QUALITIES[settings.quality];
    args.push(
      "-thread_queue_size", "64",
      "-f", "image2pipe",
      "-framerate", String(quality.fps),
      "-use_wallclock_as_timestamps", "1",
      "-i", "pipe:0",
    );
  }
  args.push(
    "-thread_queue_size", "64",
    "-re",
    "-f", "f32le",
    "-ar", "48000",
    "-ac", "2",
    "-i", "pipe:3",
  );
  return args;
}

export function recordingOutputArgs(settings, outputPath, encoder = "libx264") {
  const args = [];
  if (settings.mode === "audioOnly") {
    args.push("-map", "0:a:0", "-c:a", "libmp3lame", "-b:a", `${settings.audioBitrate}k`, "-f", "mp3");
  } else {
    const quality = VIDEO_QUALITIES[settings.quality];
    const vb = `${quality.videoBitrate}k`;
    const video =
      encoder === "h264_qsv"
        ? ["-c:v", "h264_qsv", "-preset", "veryfast", "-b:v", vb, "-pix_fmt", "nv12"]
        : hwEncoderArgs(encoder, { bitrateKbps: quality.videoBitrate, fps: quality.fps }) ||
          ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-b:v", vb, "-pix_fmt", "yuv420p"];
    args.push(
      "-map", "0:v:0",
      "-map", "1:a:0",
      "-vf",
      `scale=${quality.width}:${quality.height}:force_original_aspect_ratio=decrease,pad=${quality.width}:${quality.height}:(ow-iw)/2:(oh-ih)/2`,
      ...video,
      "-r", String(quality.fps),
      "-c:a", "aac",
      "-b:a", `${settings.audioBitrate}k`,
      "-ar", "48000",
      "-ac", "2",
      ...(settings.container === "mp4" ? ["-movflags", "+faststart", "-f", "mp4"] : ["-f", "matroska"]),
    );
  }
  args.push("-y", outputPath);
  return args;
}
