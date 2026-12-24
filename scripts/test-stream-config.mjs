import assert from "node:assert/strict";
import {
  DEFAULT_INGEST_URL,
  normalizeIngestUrl,
  sanitizeStreamSettings,
} from "../electron/services/streamSources.js";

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

console.log("Stream configuration checks passed");
