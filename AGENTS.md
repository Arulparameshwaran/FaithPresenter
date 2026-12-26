# FaithPresenter

Electron + React + Vite worship/bible presentation app.

## Commands
- Dev: `npm run dev` (vite) — Electron loads `http://localhost:5173/?window=<type>`
- Desktop: `npm run start` (vite + electron)
- Lint: `npm run lint` · Build: `npm run build`
- Packaging: `npm run dist:linux|dist:win|dist:mac` (electron-builder,
  config in `electron-builder.yml`, icons in `build/`). NSIS installers
  and DMG/pkg require Windows/macOS runners (see
  `.github/workflows/release.yml`); Linux builds work anywhere.

Note: if `ELECTRON_RUN_AS_NODE=1` is set in the environment (e.g. launched
from another Electron app), unset it before running `electron .`.
On Linux distros that block unprivileged user namespaces (Ubuntu 23.10+,
`kernel.apparmor_restrict_unprivileged_userns=1`), Electron's
`chrome-sandbox` must be root-owned mode 4755 once per install:
`sudo chown root:root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox`

## Architecture
- `electron/platform/index.js` — cross-platform adapter (Phase 2): OS/arch
  detection, FFmpeg binary candidates (`ffmpegCandidates`, `ffmpegExe`),
  `supportsProcessPause`, `defaultRecordingFolder`. Services must use this
  instead of scattering `process.platform` checks.
- `electron/state/presenterStore.js` — bible slides; broadcast as `presenter:state`
- `electron/state/mediaStore.js` — media/stage compositions (`preview`,
  `streamPreview`, `localLive`, `streamLive`); broadcast as `media:state`.
  Model: LAYER = track
  (position, visibility, ordering) owning multiple SHOTS of MIXED types (each
  shot carries its own `type`: image/video/text/audio/camera/mic + payload).
  Exactly one shot per layer is active; `flatLayer()` resolves the active shot
  (its `type` wins) for renderers. Each live output has its OWN draft:
  `take(localLive)` copies `preview` → localLive, `take(streamLive)` copies
  `streamPreview` → streamLive (`DRAFT_FOR_LIVE`/`draftForLive`); each comp's
  `takeSeq` drives its own transitions, and
  `programs.localLive` / `programs.streamLive` independently choose media vs
  bible on each output. take() also flips the target output's program flag
  to media when the taken deck has visual content (empty decks don't) —
  TAKE means "put it on air". Compositions always boot as the empty 4-track decks
  (saved layers are never restored on restart); both program flags boot false.
  `transition.type` (cut|fade|slide-*|wipe-*) drives take transitions and the
  Verses↔Lyrics program switch on displays. Display presets (Settings panel)
  snapshot settings + all compositions via `media:restoreCompositions`.
  Session-only output controls (never persisted, reset each launch):
  `state.outputs.{localLive,streamLive}` hide an output from the workspace
  (output-bar gear menu → `media:setOutputEnabled`; disabling coerces
  `liveTarget`/`displayProgram` to the other output), and
  `state.streamSource` (`"own"`|`"local"`, `media:setStreamSource`) —
  `"local"` makes streamLive MIRROR localLive: takes redirect
  streamLive→localLive then clone the result into streamLive, clearLive and
  setProgramActive apply to both, and streamLive's draft becomes `preview`
  (`draftForLiveOutput` in shared/media.js). `outputEnabled`/
  `enabledLiveComps`/`streamMirrorsLocal` helpers gate the output bar,
  ON SCREEN cycling and the Program menu.
- Media control UI (`src/app/layouts/media/`): Wirecast-style grid — left
  "Shot properties" column, slim vertical audio visualizer strips flanking
  the PREVIEW | LOCAL LIVE monitors, and a bottom "deck" of
  horizontal layer bands (top of stack first) whose shots are horizontal
  chips; clicking a chip activates it AND loads its props in the left column.
  The live monitor has its own take/clear/program-source controls, and an
  output selector (LOCAL LIVE | STREAM LIVE) swaps which draft+live pair the
  workspace edits — `preview` feeds Local Live, `streamPreview` feeds Stream
  Live. `audioBus.js` has four scopes:
  `preview`, `streamPreview`, `localLive`, and `streamLive` (each analyser → silent sink →
  destination — must reach destination or the analyser is never pulled and
  reports zeros; only one scope's monitor gate reaches the speakers). Layers
  may have ZERO shots (`shots: []`, `activeShot:
  null`) — `normalizeLayer` preserves empty arrays; empty layers use
  `type:"audio"` so they render nothing until a shot is added. Any
  composition loaded with zero layers is seeded with 4 empty layer tracks;
  the deck's bottom "+ Add layer" button appends another (`addEmptyLayer`).
- `electron/services/mediaServer.js` — local HTTP server (Range + CORS) that
  exposes picked media files to renderers (`state.mediaBase`).
- Windows (`?window=`): `control` (bible + embedded lyrics/media workspace,
  toggled by the top-nav Verses|Lyrics tabs), `display` (fullscreen per
  monitor, max 2 screens — primary + first extra; `program="auto"` follows
  `state.displayProgram` (bible canvas or that output's media program when
  its program flag is on, with program-source transitions; the stream
  connection state is irrelevant — the screen renders the composition).
  `displayProgram` is `localLive` | `streamLive` | `"selected"`; the media
  workspace's output bar has an "ON SCREEN" button cycling those three —
  `"selected"` follows `state.liveTarget` (the output being edited, kept in
  sync via `media:setLiveTarget`) resolved by `displayProgramComp()` in
  shared/media.js; the button label shows the effective output),
  `stream` (`streamLive` program output for
  FFmpeg — invisible capture window; a user-toggleable visible variant also
  exists via `media:openStreamLive`/`closeStreamLive`, `state.windows.streamLive`,
  but has no UI entry point currently), `media` (lazy standalone
  editor via `media:focus`), `media-preview`, `media-live`, `media-stream`
  (pop-out monitors).
  IMPORTANT: FFmpeg capture windows MUST use `webPreferences.offscreen:true`
  (see `offscreenWebPreferences`/`loadOffscreenRenderer` in
  `electron/windows/captureWindow.js`). A `show:false` window gets NO
  compositor BeginFrames on modern Chromium — rAF stalls and `capturePage()`
  starves ffmpeg at out_time=0. A shown-but-transparent window is NOT a
  fix: opacity hints are ignored by Wayland compositors, so a giant
  "extra" window appears on the user's screen. Offscreen rendering paints
  to a software surface with no mapped window — invisible everywhere —
  and `webContents.startPainting()` drives frames. Frames reach the pump
  via `captureFrame()` (captureWindow.js) which serves the latest 'paint'
  NativeImage for offscreen contents — `capturePage()` on offscreen can
  hang intermittently and stall the pump's busy flag forever. Visible
  windows (Stream Live monitor) still use capturePage(). The audio pipe
  (stdio[3]) MUST have an 'error' listener — EPIPE on ffmpeg exit otherwise
  crashes main (same guard as stdin).
- UI theme: design tokens in `src/shared/styles/variables.css` (deep navy dark
  + blue accent); shared control styles in `globals.css`; program transition
  keyframes in `src/app/layouts/transitions.css`.
- Renderer `src/app/layouts/mediaout/MediaStage.jsx` — shared 1920x1080 stage,
  scaled to fit; all windows are muted "slaves".
- Shot "look" fields (image/video/camera, in `MEDIA_LOOK`): CSS color grade,
  crop, blur/rotate/flip/radius/vignette (all GPU-composited), plus
  `chromaKey` — when enabled, `KeyedMedia.jsx` renders via an opt-in WebGL
  pass (~30fps, hidden media element keeps clock sync). `playbackRate` on
  video/audio shots is applied by MediaEngine + useMediaSync.
- `src/app/layouts/media/MediaEngine.jsx` + `audioBus.js` — control-window-only
  playback engine: owns clocks (reports `media:timeBatch` ~4Hz), routes each
  live output through its own program bus (`localLive` / `streamLive`, gain →
  EQ/reverb → analyser → silent sink → destination) and PREVIEW audio through
  the silent `preview` bus so all visualizers show real audio. A live comp's
  clocks/audio exist only while that output's `programs[comp]` flag is on
  media. Program audio exists exactly once, in the control window. Also runs
  one `BeatDetector` per scope (tapped off the bus master via
  `audioBus.beatTap`) and forwards beats/tempo over the `media:beats` IPC
  channel, which main.js rebroadcasts to ALL windows.
- `crowd` shot type — ONE centered pair of hands clapping at a steady rate
  (open pose ⇄ clap pose crossfade + scale punch + ±25ms human jitter).
  Rendered by `mediaout/CrowdLayer.jsx`; the two poses are images — bundled
  Noto Color Emoji PNGs in `src/assets/hands/` (open.png = 🙌, clap.png = 👏)
  by default, replaceable per-shot via `handsOpen`/`handsClap` {path,name}
  pickers for realistic transparent PNGs. Clap timing (`shot.beatSync`):
  `"manual"` (default) = self-running timer at `clapsPerSec` (default 2/sec,
  works with no music); `"auto"` = pulses on `media:beats` events for its
  composition (see `mediaout/beatBus.js`), detected by per-scope
  `BeatDetector`s in MediaEngine (whitened per-band spectral flux +
  IOI-histogram tempo + predicted grid). `autoBg` (default on) dims the
  hands to a background wash while text/lyrics shots with real content are
  on air in the same composition — hero when the screen is otherwise empty.
- `ppt` shot type — PowerPoint deck (.pptx/.pptm only, NOT legacy .ppt)
  rendered slide-by-slide. Renderer `mediaout/PptLayer.jsx` lazy-imports
  `@meshesha/pptxjs` (~350 kB chunk, only fetched when a deck is on stage),
  fetches the file via mediaUrl, `renderToHtml` → per-slide HTML+SVG cached
  per path; `shot.slideIndex` (0-based) picks the slide, `shot.fit` works
  like image fit (default contain). Control UI gets the slide count from
  `media:pptSlides` IPC → `electron/services/pptSlides.js` (loadPptx +
  listSlides in the main process, cached by file signature). Decks are
  geometry shots — resizable like images.
- YouTube Live streaming (Phase 1+3, FFmpeg + RTMPS) —
  `electron/services/streamService.js` owns one FFmpeg child process
  (`rtmps://a.rtmps.youtube.com/live2/<key>`, H.264/AAC, default 720p30
  ~3 Mbps). Lifecycle offline → connecting → live ⇄ reconnecting →
  stopping → offline, plus error; "live" is reported only after FFmpeg's
  `-progress` stream shows output time advancing — never on spawn alone.
  Bounded retries (3 attempts, 2s/5s backoff), 25 s connect timeout,
  SIGTERM→4 s→SIGKILL, full cleanup on `before-quit`. Sources in
  `streamSources.js`: `testcard` (lavfi testsrc2 + sine) and `program`
  (MJPEG frames `capturePage`'d ~fps from the invisible `?window=stream`
  `streamLive` capture window — always independent of local displays —
  written to ffmpeg stdin fd 0 with wallclock timestamps; program audio is
  interleaved Float32 PCM stereo 48 kHz on stdin fd 3 (`pipe:3`, `-re`
  paced, wallclock timestamps for A/V sync), fed by `StreamService.writeAudio`
  from the `stream:audio` IPC (control/media windows only). Phase 3:
  encoder `"auto"` (the default) resolves via `resolveEncoder`/`verifyEncoder`
  in ffmpeg.js — compile-list AND a real encode probe — with libx264
  fallback (probe-time note + one-shot init-failure fallback in `_onExit`);
  the frame pump dedups static frames via the offscreen paint `serial`
  (`captureFrameMeta` in captureWindow.js — same serial ⇒ resend previous
  JPEG, zero encode cost) and stdin backpressure uses a dynamic ~4-frame
  cap with `stats.framesDropped`/`frames`/`queueBytes` diagnostics.
  The renderer
  tap is `audioBus.setStreamTap` — an AudioWorklet (Blob-URL module for
  file:// compat, ScriptProcessorNode fallback) on the `streamLive` program
  bus post-EQ/reverb; MediaEngine enables it only while a program-source
  stream is connecting/live/reconnecting AND `programs.streamLive` is on
  media. Local monitoring is untouched (a zero-gain
  bridge keeps the tap node pulled). Backpressure: chunks drop past a
  1 MB stdin cap, counted in `stats.audioDropped`). Stream key:
  `streamCredentials.js` stores it safeStorage-encrypted in
  `userData/stream-credentials.json`; plaintext never reaches the renderer
  (masked last-4 only) and the in-memory key is dropped on stop/error. If
  the OS offers no encryption backend the key is session-memory only —
  never plaintext on disk. FFmpeg runs at `-loglevel debug` so the service
  can parse RTMP protocol markers; status exposes a `link`/`ingest` ladder
  (tcp → rtmp-handshake → connect-ack → publish-sent → transmitting).
  "live"/"transmitting" means ffmpeg is writing to the socket at speed —
  FFmpeg does NOT surface YouTube's publish acknowledgement, so remote
  ingest is never reported as confirmed; YouTube Studio is ground truth.
  Residual exposure: the key travels in the ffmpeg argv (RTMPS URL)
  because FFmpeg has no URL-from-fd/env mechanism for output protocols.
  On Linux, `/proc/<pid>/cmdline` is world-readable by default — ANY
  local user (not just same-UID) can read the key for the process
  lifetime. Mitigations, in order of practicality: (1) treat the stream
  key as a revocable bearer credential — rotate it in YouTube Studio if
  exposure is a concern; (2) run FaithPresenter under a dedicated OS user
  and/or mount /proc with hidepid=2; (3) future hardening — a local
  RTMP/FLV relay or custom publisher so ffmpeg only ever sees
  127.0.0.1. `stream:*` IPC is whitelisted to control/media windows;
  settings are re-validated in main (`sanitizeStreamSettings`) so
  renderers can't inject ffmpeg args. Settings UI: dedicated "Stream" side
  panel (`StreamPanel.jsx` wrapping `SettingsPanel/StreamSection.jsx`) —
  opened via the Verses bar Stream button, the top-toolbar Stream button,
  or View → Stream settings; it is part of `PANEL_CYCLE` like the other
  side panels. Validation checklist: docs/YOUTUBE_LIVE_VALIDATION.md.
- Local recording — `electron/services/recordingService.js` owns one FFmpeg
  child per recording (MKV/MP4 H.264+AAC or MP3 audio-only; 480p/720p/1080p30;
  QSV auto-detected with libx264 fallback). Sources: `display` (a
  `displayWindowMap` window), `localLive`, `streamLive` — the latter two
  capture the same program renderers streaming uses, including the hidden
  offscreen `createLocalLiveCaptureWindow()` (`?window=media-live`) created
  on demand. Video frames are MJPEG over ffmpeg stdin fd 0 via the frame
  pump, which must use `capture.frame` (`captureFrame` in
  captureWindow.js) — capturePage() hangs on offscreen contents. Program
  audio is a SECOND independent tap: `audioBus.setRecordingTap` →
  `recording:audio` IPC → `RecordingService.writeAudio` → fd 3 (`pipe:3`,
  `-re` paced f32le 48 kHz), with the same silence keepalive as
  StreamService so a stalled tap can't freeze the encode. Lifecycle
  offline → recording ⇄ paused → stopping → offline/error; pause/resume is
  SIGSTOP/SIGCONT (unavailable on Windows). `recording:*` IPC is whitelisted
  to control/media windows; settings re-validated via
  `sanitizeRecordingSettings` (recordingConfig.js). UI: Record button +
  `RecordingPopover` in the control Toolbar with REC indicator; history in
  `userData/recording-history.json`. Test: `npm run test:recording`.
