import assert from "node:assert/strict";
import {
  recordingInputArgs,
  recordingOutputArgs,
  sanitizeRecordingSettings,
} from "../electron/services/recordingConfig.js";
import { activeElapsedMs, finishActiveSegment } from "../electron/services/recordingTiming.js";

const defaults = sanitizeRecordingSettings({});
assert.deepEqual(defaults, {
  source: "localLive",
  mode: "audioVideo",
  container: "mkv",
  quality: "medium",
  audioBitrate: 192,
});

assert.deepEqual(
  sanitizeRecordingSettings({
    source: "display",
    displayId: "1234",
    mode: "audioVideo",
    container: "mp4",
    quality: "high",
    audioBitrate: 320,
  }),
  {
    source: "display",
    displayId: "1234",
    mode: "audioVideo",
    container: "mp4",
    quality: "high",
    audioBitrate: 320,
  },
);
assert.throws(() => sanitizeRecordingSettings({ source: "invalid" }), /Invalid recording source/);
assert.throws(() => sanitizeRecordingSettings({ mode: "videoOnly" }), /Invalid recording mode/);
assert.throws(() => sanitizeRecordingSettings({ container: "webm" }), /Invalid recording container/);
assert.throws(() => sanitizeRecordingSettings({ audioBitrate: 256 }), /Invalid recording audio bitrate/);
assert.throws(() => sanitizeRecordingSettings({ source: "display" }), /Choose a valid physical display/);

const audioOnly = sanitizeRecordingSettings({ mode: "audioOnly", container: "mp4" });
assert.equal(audioOnly.container, "mp3");
assert.deepEqual(recordingInputArgs(audioOnly).slice(-2), ["-i", "pipe:3"]);
const mp3Args = recordingOutputArgs(audioOnly, "/recording.mp3");
assert(mp3Args.includes("libmp3lame"));
assert(!mp3Args.includes("h264_qsv"));
assert(!mp3Args.includes("libx264"));

const videoSettings = sanitizeRecordingSettings({ quality: "medium", container: "mp4" });
const videoInputs = recordingInputArgs(videoSettings);
assert(videoInputs.includes("pipe:0"));
assert(videoInputs.includes("pipe:3"));
const mp4Args = recordingOutputArgs(videoSettings, "/recording.mp4", "libx264");
assert(mp4Args.includes("libx264"));
assert(mp4Args.includes("aac"));
assert(mp4Args.some((arg) => String(arg).includes("force_original_aspect_ratio=decrease")));
assert(mp4Args.includes("+faststart"));
assert(mp4Args[mp4Args.indexOf("-vf") + 1].includes("scale=1280:720"));
assert.equal(mp4Args[mp4Args.indexOf("-r") + 1], "30");

for (const [quality, resolution] of [["low", "854:480"], ["high", "1920:1080"]]) {
  const args = recordingOutputArgs(
    sanitizeRecordingSettings({ quality }),
    `/recording-${quality}.mkv`,
  );
  assert(args[args.indexOf("-vf") + 1].includes(`scale=${resolution}`));
}

// Hardware encoders produce their own -c:v fragment (autodetected per OS).
for (const enc of ["h264_qsv", "h264_videotoolbox", "h264_nvenc", "h264_amf"]) {
  const args = recordingOutputArgs(videoSettings, "/r.mkv", enc);
  assert.equal(args[args.indexOf("-c:v") + 1], enc, `${enc} encoder args`);
}
const swArgs = recordingOutputArgs(videoSettings, "/r.mkv");
assert.equal(swArgs[swArgs.indexOf("-c:v") + 1], "libx264");

const timing = { activeElapsedMs: 0, activeSegmentStartedAt: 1000 };
assert.equal(activeElapsedMs(timing, "recording", 4000), 3000);
finishActiveSegment(timing, 4000);
assert.equal(activeElapsedMs(timing, "paused", 9000), 3000);
timing.activeSegmentStartedAt = 9000;
assert.equal(activeElapsedMs(timing, "recording", 11000), 5000);
finishActiveSegment(timing, 11000);
assert.equal(activeElapsedMs(timing, "offline", 15000), 5000);

console.log("Recording configuration checks passed");
