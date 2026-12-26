# Phase 3 — Streaming Pipeline Optimization Report

Branch: `optimization` (based on `OS/Compatablity` / Phase 2 HEAD `b6238e5`)
Date: 2026-12-26

## A. Original architecture

Program-source streaming pipeline (the only path that carries real content):

```
?window=stream (offscreen BrowserWindow, 1280x720)
  → Chromium 'paint' events → latestFrames WeakMap (captureWindow.js)
  → captureFrame() → NativeImage
  → startFramePump() @ cfg.fps (streamSources.js)
      getSize → img.resize(cfg.w×cfg.h) → toJPEG(80)
  → StreamService._writeStdin → ffmpeg stdin fd 0 (MJPEG, image2pipe)
      -use_wallclock_as_timestamps 1
  → ffmpeg: mjpeg decode → -vf scale+pad → encoder → AAC audio (fd 3, -re PCM)
  → RTMPS FLV → YouTube
```

Audio: control-window `audioBus` tap → `stream:audio` IPC →
`StreamService.writeAudio` → ffmpeg fd 3 (`-re` raw f32le 48 kHz). The
renderer gates its tap on `stats.videoStarted` (first video frame written)
so A/V start within ~one audio quantum; PCM carries no timestamps.

Recording uses the same pump shape but a separate FFmpeg process, its own
IPC channel (`recording:audio`), and keeps `-vf scale,pad` because its pump
does not resize frames.

### Identified bottlenecks / risks (pre-change)

1. **JPEG encode per slot, always.** Static slides (the dominant case in
   worship software) re-encoded identical pixels 30×/s — pure CPU waste in
   the Chromium renderer process.
2. **Encoder selection was compile-list-only.** `ffmpeg -encoders` proves
   the codec exists in the build, not that the driver/device works
   (e.g. `h264_nvenc` without libcuda, `h264_vaapi` without a usable
   device). Default was hardcoded `libx264` — Intel/Apple/NVIDIA machines
   were forced onto CPU encode.
3. **Fixed 8 MB stdin cap.** ~20–50 MJPEG frames of buffering ≈ up to ~1 s
   of latency before drops started; drops were silent (no metric).
4. **Redundant `-vf scale,pad`** ran per frame even though the pump already
   resized to the exact output size.
5. **No encoder-init fallback.** A hardware encoder that passed the
   compile-list check but failed at session args burned all retry attempts.
6. **No diagnostics** for frame cadence, encode cost, queue depth, or
   dropped frames.
7. Capture window was fixed 1280×720 — 1080p streams upscaled in the pump.

## B. Optimizations implemented

All changes are incremental and reversible (single branch, no rewrites).

### 1. Duplicate-frame elimination (frame transport)
`electron/windows/captureWindow.js` now stores `{image, serial}` per
offscreen webContents; `serial` increments on every `paint` event.
New `captureFrameMeta()` returns `{image, serial}` (`captureFrame()` kept
for recording/compat — visible windows get `serial: null`).

`streamSources.js` `startFramePump()`:
- Same serial as last slot → resend the **previous JPEG buffer**; zero
  resize/encode work. Output cadence and wallclock timestamps are
  unchanged, so ffmpeg sees an identical stream.
- New/changed serial → resize (only when size differs) + `toJPEG(80)` as
  before.
- Live counters exposed on `source.stats`: `slots, captured, reused,
  skipped, noFrame, encodeMs, lastFrameBytes`.

Worship slides are static most of the time → the majority of slots now
skip JPEG encode entirely. Video/animated content still encodes every
frame (serial changes each paint).

### 2. Bounded frame queue with metrics
`StreamService._writeStdin` cap is now dynamic: `clamp(4 × lastFrameBytes,
256 KB, 2 MB)` ≈ 3–5 frames (~150 ms) of slack instead of a fixed 8 MB.
Over-cap frames are dropped **and counted** (`stats.framesDropped`).
`write()` returning false is no longer treated as a drop — Node still
queues those bytes; only the cap decision drops. `stats.queueBytes`
exposes `stdin.writableLength` live.

### 3. Intelligent encoder selection
`ffmpeg.js` (Node-only — kept out of `encoders.js` because the renderer
bundles that module via `streamSources.js`):

- `verifyEncoder(ffmpegPath, id)` — real 0.5 s lavfi encode probe to
  `-f null -`; cached per binary+encoder. Compile-listed but broken
  encoders resolve false.
- `resolveEncoder({ffmpegPath, encoders, requested})` — `"auto"` walks
  `hardwareEncoderPreference()` (darwin: videotoolbox; win32: nvenc→qsv→
amf; linux: qsv→nvenc→amf) and returns the first that is **both** compiled
  in **and** probe-verified; else `libx264`. Returns `probed` failures for
  diagnostics.

`streamService.start()`:
- `encoder: "auto"` (new default) resolves before spawn; the resolved id
  is what reaches `encoderOutputArgs`, while the user's `"auto"` choice
  persists in settings.
- Explicit hardware picks are also probe-verified; failure falls back to
  `libx264` with `encoderNote` ("failed verification — using Software").
- Status now reports `encoder` (resolved id) and `encoderNote`.
- `_onExit` detects encoder-init failures in stderr
  (`error while opening encoder`, `cannot load`, `no capable devices`, …)
  and switches the session to `libx264` **once** for remaining retry
  attempts — bounded, no infinite fallback loop.

`recordingService.js`: the auto-picked hardware encoder is probe-verified
at start; the spawn-failure and early-exit fallbacks now apply to **any**
hardware encoder (were QSV-only), still once per recording.

### 4. Removed redundant `-vf scale,pad`
Every program/testcard input already produces exactly `cfg.width ×
cfg.height` (pump resizes; testsrc2 generates at size), so the per-frame
scale filter was a no-op copy. Removed from `encoderOutputArgs`.
Recording keeps its `-vf` — its pump does not resize.

### 5. Native-resolution capture window
`createStreamCaptureWindow({width, height})` sizes the hidden offscreen
window to the stream resolution; `ensureStreamCaptureTarget(cfg)` resizes
it at (re)start when the setting changed, so 1080p streams capture 1080p
instead of upscaling 720p. The visible Stream Live monitor path is
unchanged (pump resize still applies).

### 6. Diagnostics surfaced to UI
`stats.frames` (captured/reused/skipped/noFrame/encodeMsTotal/lastFrameKB),
`stats.queueBytes`, `stats.framesDropped`, top-level `encoder` /
`encoderNote` — shown compactly in `StreamSection.jsx` (encoder in the
live stats line, drop/reuse counts, fallback note). No secrets exposed.

## C. Modified files

| File | Change |
|---|---|
| `electron/windows/captureWindow.js` | paint serial tracking, `captureFrameMeta()`, sized `createStreamCaptureWindow()` |
| `electron/services/streamSources.js` | `"auto"` encoder id + default, frame dedup pump + stats, dynamic ensure(cfg), removed `-vf` |
| `electron/services/streamService.js` | encoder resolve/verify/fallback, dynamic stdin cap + drop counting, richer status |
| `electron/services/ffmpeg.js` | `verifyEncoder()` + `resolveEncoder()` probes (Node-only) |
| `electron/services/recordingService.js` | probe-verified encoder, generic HW fallback |
| `electron/main/main.js` | `frameMeta` wiring, sized/resized capture target |
| `src/.../StreamSection.jsx` | Auto encoder option, encoder/drops/reuse diagnostics |
| `scripts/test-stream-config.mjs` | auto-encoder, probe, and pump-dedup tests |

`encoders.js` is unchanged (probe helpers live in `ffmpeg.js` to keep the
renderer-safe module free of `node:child_process`).

## D. Encoder support matrix

Probe = `ffmpeg -encoders` listing **and** a real 0.5 s encode test.

| OS | Candidates (preference order) | Verified on this machine |
|---|---|---|
| Linux | h264_qsv → h264_nvenc → h264_amf → libx264 | `h264_qsv` ✅ (Intel HD 520, /dev/dri/renderD128); `h264_nvenc` ❌ (no libcuda — correctly rejected); `h264_vaapi` listed but fails format negotiation without hwupload plumbing — not offered |
| Windows | h264_nvenc → h264_qsv → h264_amf → libx264 | not tested (no Windows host) |
| macOS | h264_videotoolbox → libx264 | not tested (no macOS host) |

VAAPI is deliberately not wired: it needs `-vaapi_device` + `hwupload`
filter plumbing that varies per distro; the format negotiation already
fails without it. Documented as a follow-up.

## E. Benchmark (this machine: Linux x64, Skylake i5-class, ffmpeg 6.1.1)

Encode throughput, 10 s of 30 fps content fed as fast as possible
(higher = more realtime headroom):

| Pipeline | libx264 veryfast | h264_qsv |
|---|---|---|
| lavfi testsrc2 720p → null | 2.13 s wall (~4.7× rt), 208% CPU | 1.02 s (~9.8× rt), 203% CPU |
| lavfi testsrc2 1080p → null | 3.98 s (~2.5× rt), 209% CPU | 1.99 s (~5× rt), 205% CPU |
| MJPEG pipe 720p → h264 | 3.22 s (~3.1× rt), 176% CPU | 1.63 s (~6.1× rt), 165% CPU |
| MJPEG pipe 1080p → h264 | 5.73 s (~1.7× rt), 189% CPU | 3.10 s (~3.2× rt), 171% CPU |

Takeaways:
- Software 1080p encode has only ~1.7× realtime headroom **before** adding
  Chromium JPEG encode + capture + IPC — QSV roughly doubles it and cuts
  ffmpeg-side CPU ~15–20%.
- Frame dedup removes the per-slot JPEG encode entirely for static
  content (the common worship case); `stats.frames.reused` vs `captured`
  quantifies it live.
- These are ffmpeg-side numbers; end-to-end CPU also includes the
  Chromium paint/JPEG work which was not separately instrumented
  (see limitations).

## F. Reliability

- Reconnect path unchanged (3 attempts, 2/5/10 s backoff, 25 s connect
  timeout) — now with encoder-init fallback so a bad hardware pick can't
  burn the attempt budget.
- Audio path unchanged: `-re` PCM on fd 3 + keepalive silence + 1 MB cap +
  drop counter. A/V alignment strategy (videoStarted-gated tap, wallclock
  video timestamps, continuous PCM clock) preserved.
- Recording/streaming remain fully independent processes/channels;
  recording gained the same probe-verify + generic HW fallback.
- Stream key handling untouched (safeStorage, sanitized logs, argv-only
  exposure documented in AGENTS.md).

## G. Remaining limitations

- **Not tested on real YouTube RTMPS** — no stream key available; all
  verification is local (unit tests, arg generation, encoder probes,
  ffmpeg throughput benchmarks).
- **Windows/macOS encoder paths untested** — arg shapes for
  videotoolbox/nvenc/amf exist and are probe-gated, but no hardware
  validation was possible on this Linux host.
- **VAAPI not implemented** (see matrix).
- **Chromium-side JPEG/paint CPU not separately benchmarked** — the dedup
  path is unit-tested (serial reuse verified) but end-to-end CPU delta
  needs a live app run.
- **No adaptive bitrate/framerate** — considered out of scope for this
  pass; dropped-frame metrics now make encoder-lag visible for a future
  adaptive layer.
- **No 60 fps profile presets** — FPS_OPTIONS already includes 50/60;
  "quality profiles" remain manual settings rather than named presets.
- Long-session (≥60 min) soak not performed.

## H. Final status

**Partially completed.** Core optimizations (frame dedup, bounded queue +
metrics, verified auto encoder selection with fallback, native-res
capture, diagnostics) are implemented, unit-tested, lint-clean, and
build-verified on Linux. Encoder auto-selection verified live on this
machine (`auto → h264_qsv`). Real-RTMPS, Windows, and macOS validation
remain outstanding.
