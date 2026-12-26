import assert from "node:assert/strict";
import {
  DEFAULT_INGEST_URL,
  normalizeIngestUrl,
  sanitizeStreamSettings,
  encoderOutputArgs,
  ENCODERS,
  createProgramSource,
} from "../electron/services/streamSources.js";
import { hwEncoderArgs, pickHardwareEncoder, isHardwareEncoder } from "../electron/services/encoders.js";
import { resolveEncoder, verifyEncoder } from "../electron/services/ffmpeg.js";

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
  encoder: "auto",
});
assert.throws(() => sanitizeStreamSettings({ source: "invalid" }), /Invalid stream source/);
assert.throws(() => sanitizeStreamSettings({ width: 100, height: 100 }), /Unsupported resolution/);
assert.throws(() => sanitizeStreamSettings({ encoder: "vp9" }), /Invalid encoder/);
assert.equal(sanitizeStreamSettings({ encoder: "auto" }).encoder, "auto");

// Encoder coverage: every concrete whitelisted encoder produces a -c:v arg
// ("auto" is a request resolved by the service, never passed to ffmpeg), and
// hardware encoders are detected from a simulated `ffmpeg -encoders` list.
const cfg = { width: 1280, height: 720, fps: 30, videoBitrate: 3000, audioBitrate: 128 };
for (const e of ENCODERS.filter((e) => e.id !== "auto")) {
  const args = encoderOutputArgs({ ...cfg, encoder: e.id }, "rtmps://x/live/key");
  const cIdx = args.indexOf("-c:v");
  assert.ok(cIdx >= 0 && args[cIdx + 1] === e.id, `${e.id} missing -c:v`);
}
// encoderOutputArgs must never emit "-c:v auto" even if called directly.
{
  const args = encoderOutputArgs({ ...cfg, encoder: "auto" }, "rtmps://x/live/key");
  const cIdx = args.indexOf("-c:v");
  assert.ok(cIdx >= 0 && args[cIdx + 1] !== "auto");
}
assert.ok(isHardwareEncoder("h264_nvenc") && !isHardwareEncoder("libx264"));
assert.equal(pickHardwareEncoder(["libx264", "h264_nvenc"]), "h264_nvenc");
assert.equal(pickHardwareEncoder(["libx264"]), null);
assert.ok(hwEncoderArgs("h264_videotoolbox", { bitrateKbps: 3000, fps: 30 }).includes("h264_videotoolbox"));
assert.equal(hwEncoderArgs("libx264", { bitrateKbps: 3000, fps: 30 }), null);

// Encoder resolution: explicit picks pass through; "auto" only selects a
// hardware encoder that is BOTH compiled in AND passes a real encode probe.
// A bogus ffmpeg path makes every probe fail → auto must land on libx264.
{
  const r = await resolveEncoder({
    ffmpegPath: "/nonexistent/ffmpeg",
    encoders: ["libx264", "h264_qsv", "h264_nvenc"],
    requested: "auto",
  });
  assert.equal(r.encoder, "libx264");
  assert.deepEqual(r.probed.sort(), ["h264_nvenc", "h264_qsv"].sort());
}
{
  const r = await resolveEncoder({
    ffmpegPath: "/nonexistent/ffmpeg",
    encoders: ["libx264"],
    requested: "h264_nvenc",
  });
  assert.equal(r.encoder, "h264_nvenc"); // explicit choice is the caller's problem
}
assert.equal(await verifyEncoder("/nonexistent/ffmpeg", "h264_qsv"), false);
assert.equal(await verifyEncoder("/nonexistent/ffmpeg", "libx264"), true);

// Frame pump: identical paint serials must reuse the previous JPEG instead
// of re-encoding (the static-slide fast path); a serial change forces a new
// encode. Runs on real timers at 60 fps for ~250 ms.
{
  const wc = { isDestroyed: () => false };
  const img = {
    getSize: () => ({ width: 640, height: 360 }),
    resize: () => img,
    toJPEG: () => Buffer.alloc(1024, 7),
  };
  let serial = 1;
  let writes = 0;
  const source = await createProgramSource(
    { width: 640, height: 360, fps: 60 },
    {
      ensure: async () => {},
      get: () => wc,
      frameMeta: async () => ({ image: img, serial }),
      write: () => { writes += 1; return true; },
    }
  );
  await new Promise((r) => setTimeout(r, 120));
  serial = 2; // simulate one repaint
  await new Promise((r) => setTimeout(r, 120));
  source.close();
  const s = source.stats;
  assert.ok(s.captured >= 1, "expected at least one encoded frame");
  assert.ok(s.reused > s.captured, `expected mostly reused frames, got ${JSON.stringify(s)}`);
  assert.equal(writes, s.captured + s.reused, "every slot should write exactly one frame");
}

console.log("Stream configuration checks passed");
