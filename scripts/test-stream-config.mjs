import assert from "node:assert/strict";
import {
  DEFAULT_INGEST_URL,
  normalizeIngestUrl,
  sanitizeStreamSettings,
  encoderOutputArgs,
  ENCODERS,
} from "../electron/services/streamSources.js";
import { hwEncoderArgs, pickHardwareEncoder, isHardwareEncoder } from "../electron/services/encoders.js";

assert.equal(DEFAULT_INGEST_URL, "rtmps://a.rtmps.youtube.com/live2");
assert.equal(normalizeIngestUrl(""), DEFAULT_INGEST_URL);
assert.equal(
  normalizeIngestUrl("a.rtmp.youtube.com/live2"),
  "rtmps://a.rtmps.youtube.com/live2",
);
assert.equal(
  normalizeIngestUrl("rtmp://a.rtmp.youtube.com/live2"),
  "rtmps://a.rtmps.youtube.com/live2",
);
assert.equal(
  normalizeIngestUrl("rtmps://a.rtmp.youtube.com/live2"),
  "rtmps://a.rtmps.youtube.com/live2",
);
assert.equal(
  normalizeIngestUrl("rtmps://b.rtmp.youtube.com/live2"),
  "rtmps://b.rtmps.youtube.com/live2",
);
assert.equal(
  normalizeIngestUrl("rtmps://a.rtmps.youtube.com/live2"),
  "rtmps://a.rtmps.youtube.com/live2",
);
assert.equal(normalizeIngestUrl("https://example.com/live"), "");
assert.equal(
  normalizeIngestUrl("rtmps://user:pass@example.com/live?x=1#frag"),
  "rtmps://example.com/live",
);

assert.deepEqual(sanitizeStreamSettings({}), {
  source: "testcard",
  width: 1280,
  height: 720,
  fps: 30,
  videoBitrate: 3000,
  audioBitrate: 128,
  encoder: "libx264",
});
assert.throws(() => sanitizeStreamSettings({ source: "invalid" }), /Invalid stream source/);
assert.throws(() => sanitizeStreamSettings({ width: 100, height: 100 }), /Unsupported resolution/);

// Encoder coverage: every whitelisted encoder produces a -c:v arg, and
// hardware encoders are detected from a simulated `ffmpeg -encoders` list.
const cfg = { width: 1280, height: 720, fps: 30, videoBitrate: 3000, audioBitrate: 128 };
for (const e of ENCODERS) {
  const args = encoderOutputArgs({ ...cfg, encoder: e.id }, "rtmps://x/live/key");
  const cIdx = args.indexOf("-c:v");
  assert.ok(cIdx >= 0 && args[cIdx + 1] === e.id, `${e.id} missing -c:v`);
}
assert.ok(isHardwareEncoder("h264_nvenc") && !isHardwareEncoder("libx264"));
assert.equal(pickHardwareEncoder(["libx264", "h264_nvenc"]), "h264_nvenc");
assert.equal(pickHardwareEncoder(["libx264"]), null);
assert.ok(hwEncoderArgs("h264_videotoolbox", { bitrateKbps: 3000, fps: 30 }).includes("h264_videotoolbox"));
assert.equal(hwEncoderArgs("libx264", { bitrateKbps: 3000, fps: 30 }), null);

console.log("Stream configuration checks passed");
