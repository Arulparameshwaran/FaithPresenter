# Wirecast-style Audio / Video / Camera / Microphone Redesign — Research + Implementation Prompt

> **How to use:** copy everything between `BEGIN PROMPT` and `END PROMPT` into the coding agent. The research notes above it explain *why* the prompt asks for these patterns.

---

## Research notes — Wirecast patterns worth mirroring

Sources: Wirecast Windows/Mac User Guide (Telestream), "Wirecast Shot Properties Panel" (wirecast.io), "Video Filters for Shots and Sources", "Chroma Key Features", "Multi-Track Audio Routing", "Mix Minus", "Audio Inspector", "Setting up a camera and audio shot".

**1. Shot Editor is a tabbed inspector, not one long scroll.**
Wirecast's Shot Editor has six context tabs: `Shot Layers`, `Shot Layer Properties`, `Audio Properties`, `Video Filters` (formerly Chroma Key), `Smooth Transition Properties`, `Source Properties`. The `Source Properties` tab title changes by source type (e.g. Playlist Properties, System Device Properties).

**2. Shot Layer Properties** contains:
- Position (X/Y), Size (W/H) with an aspect-ratio lock, gear for px/% units
- Scale jog wheel, `Scale to Fit`, `Reset Position`
- Fill modes: Lock Aspect Ratio, Lock and Fill Width, Lock and Fill Height, Stretch to Fill
- X / Y / Z rotation, Opacity, Reflection, Matte
- collapsible Crop (L/R/T/B with reset), Color (reset), Drop Shadow (enable, color, angle, offset, reset)
- PTZ section on PTZ cameras (out of scope here)

**3. Audio Properties tab** contains:
- Volume slider, Pan slider, live level Meter
- Speaker icon = mute source (turns gray when muted)
- Monitor / headphone control (does not affect program output)
- Channel mapping (Map button / multi-track routing) and channel selection L/R
- Mix-Minus: exclude one source from the *local monitor* mix only, never from the program output (prevents mic feedback/slapback)
- `Apply to All` (apply one source's settings to all instances)
- optional audio FX (VST3 etc. — not feasible/needed in this app)

**4. Audio Mixer / Audio Inspector** is a single panel controlling all audio sources:
- Master meter + master control + headphone monitor mute
- Live/hardware source strips (mics, audio inputs, cameras with embedded audio) and per-shot audio strips
- Each strip: meter, fader/volume, mute, monitor (headphones), mix-minus, rename label
- Multiple audio outputs / tracks (Pro only — out of scope)

**5. Source properties for capture devices** include:
- device selection, input format (resolution / frame rate / progressive), audio source dropdown (embedded device audio or separate audio input), manual/automatic format selection
- Video Filters (Blur, LUT, Chroma Key) can be applied per source or per shot layer; Chroma Key has key color/picker, threshold, black/white clip, alpha preview, and Chroma/Luma/Color key types (the app already has a WebGL chroma key — keep that engine and redesign its controls).

**6. Main window layout**:
- Center: Preview and Live monitors side by side with per-monitor audio meters, monitor-audio headphone toggles, and final-mix volume; transition buttons and `Go` under the preview/live area.
- Left: tabbed Shot Editor for the selected shot.
- Bottom: `Main Shot List` — rows (layers) of shots, top layer = Layer 1, red/green LED on each shot card, add-shot `+` menu grouped by source type, eye/speaker toggles per layer.
- `AutoLive` bypasses preview and takes a shot live on click; already present in this app.

**Mapping to this codebase:** the app already has Wirecast's core model (Preview/Live compositions, Take, AutoLive, layers owning shots, transition bar, flanking meters, bottom layer deck). What is missing is the **tabbed Shot Editor**, **full per-shot audio controls + metering + monitoring**, **camera capture properties**, **microphone input processing**, and **per-source audio routing**. Reuse existing primitives (WebGL keyer, geometry overlay, text/crowd/PPT renderers, PreviewTransport, hotkeys) rather than rebuilding them.

---

BEGIN PROMPT

# Task: Redesign the Audio, Video, Camera and Microphone shot functions/properties UI to feel like Wirecast

## Role & goal
You are working in `/home/arul/Projects/FaithPresenter`, an Electron + React + Vite worship/bible presentation app. Redesign the **media workspace's shot inspector, audio pipeline, and camera/microphone/audio/video shot properties** so they resemble Wirecast's pro broadcast workflow: a compact **tabbed Shot Editor** on the left, a **per-shot Audio tab** with live meter/fader/pan/mute/monitor/mix-minus/channel controls, a **Source tab** with real capture device settings, and an optional compact **Mixer tab** listing every audio-producing source on the current composition. Keep all existing features working (text shots/lyrics, crowd clapper, PowerPoint decks, songs panel, transitions, AutoLive, hotkeys, geometry dragging, preview transport, persistence).

This is a UI + data-model + audio-engine change in the current codebase. Do **not** add dependencies. Do **not** rewrite the app architecture or move state out of the main process.

## Read these first
- `AGENTS.md`, `docs/PROJECT.md`
- `electron/state/mediaStore.js` — shot schema, `SHOT_DEFAULTS`, `MEDIA_LOOK`, `normalizeShot`, `take`, `applyTimeUpdates`
- `src/app/layouts/media/ShotProps.jsx` — current 1,473-line monolithic inspector (the main thing being redesigned)
- `src/app/layouts/media/MediaLayout.jsx` + `MediaLayout.module.css` — left props pane, monitors, PreviewTransport, monitor audio buttons, deck
- `src/app/layouts/media/LayerList.jsx` — bottom layer bands and shot chips
- `src/app/layouts/media/MediaEngine.jsx` — control-window-only clock + audio engine
- `src/app/layouts/media/audioBus.js` — WebAudio bus (currently per-channel gain only)
- `src/app/layouts/media/LevelMeter.jsx` — master meter canvas
- `src/app/layouts/media/MonitorDock.jsx` — transition bar + TAKE LIVE
- `src/app/layouts/mediaout/StageLayer.jsx`, `MediaStage.jsx`, `lookUtils.js`, `KeyedMedia.jsx`, `useMediaSync.js` — shared render path used by all windows
- `electron/main/main.js` (media IPC + permission handlers), `electron/preload/preload.cjs`

## Current limitations to fix
1. `ShotProps.jsx` renders every section as one long vertical scroll (Shot, Media, Transport, Color, Crop, Frame, Effects, Chroma key, Text, Geometry, Camera, Mic, Crowd). Camera/mic/audio controls are tiny fragments at the bottom.
2. Audio is only `volume` (0–1) + `muted` on audio/video/mic shots. No pan, no channel mode, no per-source meter, no per-source monitoring, no mix-minus.
3. `audioBus.js` channels are a single `GainNode`; `LevelMeter` only meters the whole scope (preview/live master), never a single shot.
4. Microphones are captured **live-only** in `MediaEngine`, with hard-coded `echoCancellation: true, noiseSuppression: true`, no AGC toggle, no per-shot meter, and duplicated capture if a mic appears in both compositions / multiple shots.
5. Camera shots only expose `deviceId` + `facingMode`; capture is fixed at ideal 1280×720, every window (including every display window) opens its own capture, no resolution/frame-rate controls, no mirror/self-view property, no way to route camera/mic audio through the engine.
6. Device dropdowns duplicate `enumerateDevices` logic inline and show raw labels only; no refresh, no permission hint, no disconnected-device handling.
7. Audio-only shots have no visual identity beyond an "AUD" text badge; camera/mic/audio cards and menus don't read like Wirecast.

## Hard constraints
- Electron + React + Vite, existing CSS Modules and design tokens (`src/shared/styles/variables.css`). Do not introduce Tailwind/styled-components/new packages.
- Main-process stores remain the single source of truth; renderers only call `window.mediaApi`/`useMediaState`. Avoid breaking existing IPC channel names/signatures; add new APIs only if genuinely required (device enumeration can stay renderer-side via `navigator.mediaDevices`).
- Preserve the always-fresh boot behavior: both compositions boot as 4 empty tracks, `programActive: false`, only transition persists. No saved-layer restore changes.
- Preserve all existing shot types and fields: `image`, `video`, `audio`, `text`, `camera`, `mic`, `crowd`, `ppt`. Legacy/partial shot objects must keep working via `normalizeShot` defaults (no data migration needed for in-session state; unknown old fields must still render).
- Preserve existing look features: `fit` cover/contain/stretch, color grade, crop, frame (opacity/rotate/flip/radius/border/vignette), effects (blur/sharpen/shadow), WebGL chroma key + sharpen path, text content/style/presets, PPT slide nav, crowd clap settings, hotkeys, AutoLive, preview transport, In/Out/loop/onEnd/playbackRate semantics, geometry overlay drag/resize, keyboard nudging.
- All shared renderers (`mediaout/*`) are used by display windows, pop-out monitors, and the control window. Any change there must stay performant and work muted/slave in non-control windows.
- Accessibility & polish: every icon button needs `title`/`aria-label`; visible focus state; no horizontal overflow at 300px panel width; disabled controls visibly disabled; run `npm run lint` and `npm run build`.

## Desired structure

### 1) Shot Editor: context tabs instead of one long scroll
Replace the single scroll in `ShotProps.jsx` with a Wirecast-style **tabbed inspector** rendered in the left pane (`MediaLayout.jsx` pane head becomes `Shot Editor` or keeps `Props` tab). The selected shot header should always show:
- shot type icon/badge (colored chip per type), editable shot name (keep `CaretField` undo/caret behavior), layer name + "L#", and an audio mute icon if the shot has audio and is muted.
- Below header: a horizontal tab strip (scrollable if narrow) + the active tab body. Persist the active tab per shot type in localStorage if convenient, otherwise default per type.

Context tab matrix (only show tabs that apply):
| Shot type | Tabs (default tab first) |
|---|---|
| `image` | **Properties** · Filters · Source |
| `video` | **Properties** · Audio · Filters · Source (label "Video") |
| `camera` | **Properties** · Audio · Filters · Source (label "Camera") |
| `audio` | **Audio** · Source (label "Audio") |
| `mic` | **Audio** · Source (label "Microphone") |
| `text` | **Content** · Style (preserve existing controls/presets) |
| `ppt` | **Properties** · Filters · Slides (label "Presentation"; keep current slide nav/count) |
| `crowd` | **Clap** (existing clapping hands controls) · Properties · Filters |

Tab contents:
- **Properties** (visual shots): keep geometry X/Y/W/H in a compact 2×2 grid at top, then Fill/Fit mode, Scale-to-fit / Reset-position buttons (Wirecast-like), Crop L/R/T/B, Color grade (brightness/contrast/saturation/hue/grayscale/sepia/invert + backdrop color + reset), Transform/frame (opacity, rotate, flip, corner radius, border width/color, vignette), all inside compact collapsible cards (default open for position/fill; others collapsed if needed). Do not lose any existing control.
- **Filters**: blur, sharpen, drop shadow (with offsets/blur/color), chroma key with enable + key color + tolerance/softness/spill + hint; keep the existing WebGL mounting rule. Group into cards: "Blur & Sharpen", "Drop Shadow", "Chroma Key". For `ppt`/`image`/`video`/`camera`/`crowd` as appropriate (crowd currently excludes chroma/sharpen — keep exclusion).
- **Content/Style** for text: split existing long text section into Content (mode/file/title/text/lrc/clock sync/scroll speed) and Style (presets/font/size/colors/alignment/checks/outline/shadow/box/fit). Preserve every field.
- **Slides** for ppt: existing slide prev/next/jump/count UI.
- **Clap** for crowd: existing hands/beatSync/bg controls.
- **Source** by type:
  - `image`: file picker row (name/Change/Remove), Fit select, media info.
  - `video`/`audio`: file picker, Fit (video only), and a redesigned **Transport** card: play/pause, scrubbing bar with time/total, speed, Loop, In/Out seconds, End behavior (hold/loop/remove). Move Volume/Mute out of Transport into the Audio tab. Keep `Muted`/volume behavior identical. Show a clear hint that audio is heard/metered only in the control window's engine.
  - `camera`: **Camera device**, **Facing** (user/environment), **Resolution** (Auto / 1080p / 720p / 480p), **Frame rate** (Auto / 24 / 30 / 60), **Mirror (self-view)** toggle, **Audio input** select ("No audio", "Default input", or any `audioinput` device including camera mics). Device picker must refresh on `devicechange`, show a refresh button, request permission lazily when opened if labels are empty, and display a clear warning if the currently configured device is disconnected/unavailable.
  - `mic`: **Microphone device** (same picker), and audio input processing controls (see Audio tab below).
  - `audio`/`video` already covered.

### 2) Audio tab (for `audio`, `video`, `camera`, `mic`)
Make this feel like Wirecast's Audio Properties + Audio Inspector strip. Fields on the shot:
- Existing `volume` (keep linear 0–1 for backward compatibility; default 1) — render as a comfortable fader/slider with a numeric percent input and a dB readout (`20*log10(volume)`, show `-∞ dB` at 0). Double-click fader resets to 100%. Keep `muted`.
- New fields with defaults on every shot (add to a shared `AUDIO_DEFAULTS` spread into `SHOT_DEFAULTS` or `makeShot`, and normalize in `normalizeShot`):
  - `pan`: number `-1..1`, default `0` (L100 / C / R100, detent snap near 0, double-click resets).
  - `channelMode`: `"stereo" | "left" | "right" | "mono"`, default `"stereo"` (Stereo = pass through, Left/Right = use that source channel for both outputs, Mono = downmix L+R).
  - `monitor`: boolean, default `true` — include this source in the local monitoring mix (headphone/speaker); **never affects program output**.
  - `mixMinus`: boolean, default `false` — exclude this source from local monitoring only (anti-feedback for own mic/camera); **never affects program output**.
  - For `mic`: `echoCancellation` (default true), `noiseSuppression` (default true), `autoGainControl` (default false) — exposed as "Input processing" toggles in the Audio tab or Microphone Source tab (pick one; put device in Source and processing in Audio under "Input processing").
  - For `camera`: `audioDeviceId` (null = no camera audio; special default value `"default"` = system default input; otherwise a deviceId string). Camera audio is captured by the control window's `MediaEngine` via `getUserMedia({audio: {...}, video: false})`, not from the camera video stream.
- Audio tab layout (top to bottom):
  1. **Source strip header**: device/file name + type chip + big **Mute** button (speaker icon, gray when muted) and **Monitor/Mix-Minus** toggles with tooltips explaining "monitor does not affect program".
  2. **Level meter**: per-source segmented meter (see engine section) with dB readout, showing the shot's channel in the currently edited composition (`preview` or `live`). When the shot is not active/captured, meter idles at zero with a small hint ("Send to Preview/Live to meter" or "No audio"). Horizontal meter in the inspector is fine; reuse/extend `LevelMeter`.
  3. **Fader row**: range + numeric `%` + dB readout + reset.
  4. **Pan row**: range -100..+100 with L/C/R markers + numeric + reset.
  5. **Channel mode** segmented buttons: Stereo / Left / Right / Mono.
  6. **Monitoring** row: Monitor checkbox + Mix-Minus checkbox + explanatory hint; note interaction with the existing preview/live monitor buttons next to the flanking meters.
  7. For `mic` (and optionally camera audio): **Input processing** toggles (Echo cancellation, Noise suppression, Auto gain). These change `getUserMedia` constraints and must reopen the stream when toggled.
  8. For `video`/`audio`: note embedded file audio is routed through the same channel controls.
- Non-audio shots (`image`, `text`, `ppt`, `crowd`) do not show the Audio tab (text/crowd still support audio? No — only `audio`, `video`, `camera`, `mic` are audio-capable).

### 3) Audio pipeline (`audioBus.js` + `MediaEngine.jsx`)
Implement real per-source audio so the UI is not cosmetic.

**Data flow**
- `MediaEngine` (control window only, mounted by `ControlLayout`) remains the clock + audio authority for both compositions.
- Extend `MediaEngine` reconciliation:
  - `audio`/`video` with `media.path`: as today, one hidden element per `comp:layer`, routed into the scope bus; apply all new channel fields every state change.
  - `mic`: capture in **both** preview and live (Wirecast-style source), not live-only. Use a **shared, ref-counted capture cache keyed by device + processing constraints** so multiple shots/compositions using the same device reuse one `MediaStream` instead of failing/duplicating. When constraints change, tear down and recreate only the affected stream.
  - `camera` with `audioDeviceId`: create a channel-only audio entry (no clock) that captures the selected audio input (or default) via the same capture cache, routed to the scope bus; when absent, no audio for camera.
  - Hidden/cleared/previewOff layers: no capture, no clock, no meter, as today.
  - Keep the existing preview varispeed rule: preview audio is muted when `playbackRate !== 1` (but still counts for preview meter? Preserve current behavior: gain 0 for preview off-speed). Keep live EQ/reverb chain and beat detectors working.
  - Keep `take()` starting media playback on live, time reporting via `media:timeBatch`, and `applyTimeUpdates` behavior unchanged.
- `audioBus.js`:
  - Replace the per-channel bare GainNode with a small channel strip graph:
    `source -> faderGain (volume * (muted?0:1)) -> channelMode (splitter/merger or equivalent) -> StereoPanner(pan) -> channelAnalyser -> two sends`:
    - **program send** → scope program master → existing live EQ/reverb → scope program analyser (feeds master `LevelMeter` strips as today)
    - **monitor send** (`monitor && !mixMinus && !muted ? 1 : 0`) → scope monitor mix → (same live FX chain or a mirror copy so monitoring matches program tone) → scope monitor gate (existing exclusive preview/live monitor selection + master monitor button) → `ctx.destination`
  - Destination must be fed by the monitor chain only, so `monitor:false` or `mixMinus:true` truly removes only that source from what the operator hears while the program bus still carries it (program bus still feeds the scope meter and is what a future encoder tap would use). Keep the existing exclusive "only one scope monitored at a time" rule and persisted `fp-monitor-audio` setting.
  - Expose at least:
    - `applyChannel(scope, id, {volume, muted, pan, channelMode, monitor, mixMinus})` or equivalent setters (called from `MediaEngine` whenever state changes)
    - `getChannelAnalyser(scope, id)` for per-source meters (channel keyed before `scope:id` existed as `scope:id`; reuse a stable id: layer id for layer audio/mic entries, and e.g. `` `${layerId}:audio` `` for camera audio if needed — document the key scheme)
    - keep `setChannelGain`/`attachElement`/`attachStream`/`detachChannel`/`setEQ`/`setReverb`/`getAnalyser`/`setMonitorScope`/`getMonitorScope`/`beatTap`/`ensureAudio` working for existing callers or migrate all callers cleanly.
  - Ensure analysers are in a pulled path so channel meters never report zeros when connected; clean up nodes on detach.
  - Be tolerant of mono streams (`channelCount` 1) for channelMode handling; no exceptions/crashes.
- `LevelMeter.jsx`: accept optional `channelId` (meter that channel's analyser instead of the scope master), plus comfortable props for the inspector variant (e.g., orientation/label/compact). Keep the existing flanking PREVIEW/LIVE strips visually intact (same green/amber/red segmentation, peak hold, dB text). Add per-source meter instance(s) where needed (Audio tab, Mixer strips). It must redraw when mounted/unmounted cleanly and report `-∞ dB` when there is no signal/analyser.
- `MonitorDock`/PreviewTransport: keep existing controls; only change if needed to reflect panel structure. Keep TAKE LIVE in live monitor footer. Keep preview transport browser-level scrub/speed/loop working.
- In the Audio tab and any Mixer strip, show a brief inline note when the selected shot's audio is silent by design (muted, monitor off, mix-minus on, or preview at non-1× speed).

### 4) Camera/microphone rendering changes (`mediaout/*`)
- `StageLayer.jsx` `CameraLayer`:
  - Build `getUserMedia` constraints from `deviceId`, `facingMode`, new `resolution` and `frameRate` fields (ideal width/height/fps mapping; `"auto"`/absent = current behavior). Re-open capture when any of these change.
  - Apply `mirror` (new camera default `false`) via `lookUtils.lookStyle` combined with `flipH`/`flipV` rotation math (both flags must compose correctly; do not double-flip wrong axis). Do not mutate existing `flipH` semantics for non-camera shots.
  - Keep silent muted rendering in every window; camera audio only comes from `MediaEngine`, never from these video elements.
  - Show a neighborly fallback message ("Camera unavailable — check device/permission") on capture failure/if stream ends (track `onended`), not just a blank placeholder.
  - Keep `KeyedMedia` path working for chroma-key/sharpen with resolution/frameRate changes (the stream prop updates; do not break keying).
- `MediaEngine` camera-audio capture uses audio-only constraints `{deviceId: ..., echoCancellation/noiseSuppression/autoGainControl?}` — mirror audio processing defaults for camera audio if exposed; at minimum echoCancellation/noiseSuppression true, AGC false as defaults.
- No changes needed to display windows' media sync except ensuring new camera constraints update on prop change (StageLayer effect deps).
- Audio/video rendering: display windows stay muted and slave to engine clock; no changes to `useMediaSync` semantics.

### 5) Bottom layer deck & type picker (`LayerList.jsx`)
Restyle toward Wirecast's Main Shot List without changing the layer/shot model:
- Keep one horizontal band per layer (top of stack first), with L# badge, layer name, eye visibility toggle, off-screen toggle, gear settings, shot chips. Add a **lock** toggle if straightforward (the store already has `locked`; at minimum show lock state; if implementing, prevent deck/overlay geometry drag of locked layers).
- Shot chips: type icon/badge (use small SVG icons instead of just "IMG/VID/…" text), thumbnail preview for image/video, styled text mini-preview, better audio/mic/camera/ppt/crowd identity, and a small **speaker/mute icon** on audio-capable shots that shows muted state and toggles `muted` directly (stopPropagation) — plus active/selected indicators (e.g., green/red LED-like dot; active = on this composition, selected outline). Double-click chip selects and opens Shot Editor "Properties"/default tab (optional nice touch).
- `+ Shot` menu: group items like Wirecast with small headings:
  - Capture: Camera, Microphone
  - Media: Image, Video, Audio, PowerPoint
  - Graphics: Text, Crowd (clap)
  Keep existing click flow (`onAddShot(layer.id, type)`); ensure portal menu positions correctly near viewport edges, closes on backdrop/Esc.
- Keep drag-reorder within/between layers, delete/duplicate buttons, and `+ Add layer` behavior.

### 6) Compact Mixer (Wirecast Audio Inspector feel)
Add a third top-level tab in the left pane: `Props | Mixer | Songs` (`paneTab` state gains `"mixer"`).
- Mixer shows controls for the **currently edited composition** (`preview` or `live`):
  - Master row: scope label, master `LevelMeter` (scope), scope monitor headphone toggle (reuse/align with existing monitor button semantics), and current scope monitor state. (Master volume/EQ can stay out unless easy; do not break existing audioBus live EQ/reverb defaults.)
  - One compact channel strip per active audio-capable shot in that composition: audio shot (path), video shot (path), mic shot, camera shot with `audioDeviceId` (and optionally any active camera without audio shown dimmed with "No audio"? Prefer only audio-producing sources). Each strip shows: type icon + shot/layer name, small horizontal meter for that source's channel (`channelId`), fader (volume), mute button, monitor (headphone) toggle, mix-minus toggle, pan maybe in a tooltip/second row (keep it compact — inspector holds full controls). Editing from a mixer strip must patch the shot on the edited composition via existing `onPatchShot(layerId, shotId, patch)` path, and clicking the strip name selects that layer/shot so Props opens it.
  - If the composition has no audio-producing shots, show an empty state ("No audio sources in Preview").
- Do not build multi-track routing, VST/FX racks, or recording buses — out of scope. Keep mixer strips dense and scrollable inside the left pane.

### 7) Devices helper (`src/app/layouts/media/devices.js`, new)
Create a small shared module/hook used by ShotProps Source tab and anywhere else:
- `useMediaDevices(kind)` (`"audio"` or `"video"`): enumerates `navigator.mediaDevices.enumerateDevices()`, filters `audioinput`/`videoinput`, subscribes to `devicechange`, exposes `{ devices, loading, error, refresh, requestLabels }`.
- Only request permission (e.g. `getUserMedia({video: kind === "video", audio: kind === "audio"})` then immediately stop tracks) when the user explicitly clicks refresh/open device menu if labels are blank — never on app boot. Labels fallback to `Microphone N` / `Camera N`.
- `DeviceSelect` component: shows select + refresh icon button + unavailable current device option with warning styling; used for camera/mic/camera audio input. "No audio" option only where relevant (camera audio).
- Where a shot's saved `deviceId` is not in the list, preserve its value in a disabled/warning option ("Disconnected device") rather than silently resetting it.

### 8) Styling (Wirecast-like, within app theme)
- Scope media-workspace refinements to `MediaLayout.module.css` (and any new css module you add, e.g. `ShotEditor.module.css` if splitting `ShotProps`). Reuse existing tokens; if you need denser Wirecast-like neutrals, add scoped custom properties on `.layout` (e.g. `--se-panel`, `--se-field`, `--se-tab-active`) rather than hardcoding hex values across files. Do not alter `variables.css` global tokens in a way that regresses Verses/control screens.
- Visual language: compact 11–13px labels, 24–30px control rows, recessed input fields, thin 1px borders, uppercase micro-section headers, segmented tab strip with active accent underline or filled tab, icon buttons with hover/active states, meters with green/amber/red segments, red LIVE/record semantics unchanged. Keep current monitors/transition/take bar layout intact; adjust only to fit the new left-pane headings and tabs.
- No layout jitter when switching shot types/tabs; ensure left pane still resizes 300–560px smoothly and contents scroll inside `.propsBody`.

## Implementation order (do it in phases, keep app runnable after each)
1. **Schema + helpers**: add audio defaults, camera/mic fields in `mediaStore.js`; create `devices.js`; update `lookUtils` for camera mirror; extend `LevelMeter`/`audioBus` APIs minimally.
2. **Audio engine**: upgrade `audioBus` channel strip graph and `MediaEngine` reconciliation (pan/channel/monitor/mix-minus, mic preview+live shared capture cache, camera audio entries, constraint reopen). Keep existing behavior/tests passing.
3. **Shot Editor**: split `ShotProps.jsx` into a tabbed inspector (new small subcomponents in same folder or new files), move existing controls into Properties/Filters/Content/Style/Slides/Clap/Source, build new Audio tab and Camera/Mic Source tab, preserve all existing patch paths and presets.
4. **Mixer tab**: add to `MediaLayout` left pane, wire to active composition and shot patches.
5. **Layer deck/type picker polish**: icons, mute toggles on chips, grouped add-shot menu, lock visibility.
6. **Cleanup & verification**: remove dead code/CSS, lint, build, manual runtime checks.

## Acceptance criteria (verify each)
- [ ] Selecting any shot shows a compact left **Shot Editor** with only the relevant tabs; switching types never shows another type's junk; active tab defaults are sensible (camera→Camera, mic→Audio, audio→Audio).
- [ ] All pre-existing controls still work: image/video/audio file choose/change/remove; video/audio transport (play, scrub, rate, loop, in/out, onEnd), color/crop/frame/effects/chroma key; text content/style/presets; PPT slide nav; crowd clapping; geometry grid + stage drag/resize; arrow-key nudge; preview transport bar; hotkeys; AutoLive; transitions; Take/Clear Live; Songs tab untouched.
- [ ] **Audio tab** exists for audio/video/camera/mic; changing volume/pan/channel mode/mute/monitor/mix-minus patches the shot and is reflected in actual audio output in the control window (audible/behavioral):
  - Mute silences that source completely.
  - Volume scales the source; dB readout correct; 100% = 0 dB.
  - Pan shifts L/R balance audibly (StereoPanner or equivalent), center detent resets cleanly.
  - Channel mode Left/Right/Mono produces the expected channel selection without crashing on mono streams.
  - Monitor off or Mix-Minus on removes only that source from local monitoring while the scope's program meter still shows it (program unaffected); other sources remain audible; existing exclusive preview/live monitor toggle still applies.
- [ ] **Per-source meter** in the Audio tab animates in real time for the selected active shot in the edited composition (use a real `AnalyserNode` per channel); master flanking PREVIEW/LIVE meters still work and still show the post-FX scope signal. Meter falls to zero when muted/silent and displays `-∞ dB` appropriately.
- [ ] **Microphone**: captured in Preview and Live via shared ref-counted per-device capture; changing echoCancellation/noiseSuppression/autoGainControl reopens capture with new constraints; same mic used in two shots/compositions does not fail or double-open; mic meter in Audio tab works when active; no mic capture when layer hidden/off/previewOff.
- [ ] **Camera**: Source tab device list refreshes on devicechange, shows labels after lazy permission request, warning for disconnected saved device; resolution/frameRate/facing/mirror changes reopen the capture and render correctly in control, pop-out, and display windows; mirror and flip compose correctly; capture failure shows an informative placeholder. Camera audio input dropdown ("No audio"/default/each audioinput) routes into the engine's bus when selected, with Audio tab controls/meter working. Changing camera audio device cleanly detaches the old capture.
- [ ] **Mixer tab** lists all audio-producing active shots of the edited composition with live per-source meters; fader/mute/monitor/mix-minus edits patch state and take effect; clicking a strip selects that shot; empty state appears when none; switching Preview/Live edit mode updates the list.
- [ ] **Devices** behavior: no permission prompt at app boot; device labels work; unavailable devices are preserved with warning; `devicechange` updates lists live.
- [ ] **Layer deck**: grouped `+ Shot` menu with all 8 types still adds shots; audio-capable chips expose a mute toggle; active/selected indicators readable; layer lock/eye/off-screen/gear buttons still work; drag reorder still works.
- [ ] No regressions in non-media windows/features; `npm run lint` passes; `npm run build` succeeds; no console errors from repeated mount/unmount of meters, audio nodes, or capture streams; no memory/track leaks (stop tracks on detach/unmount).

## Out of scope (do not implement)
- Real streaming/encoding outputs or recording (no RTMP, no file encoder, no multi-track routing/ISO recording).
- VST3/plugin FX racks, LUT file picker, PTZ hardware control, virtual sets, NDI/Web Stream sources, SDI capture hardware settings, keying algorithm changes, multi-channel >2 hardware mapping UI, `Apply to All` bulk copy (may be mentioned in hint only if desired).
- Changes to Bible/Verses screens, theme redesign of the whole app, or hotkey editor redesign (unless needed to add hotkeys for new actions — not required).

## Final response expectations
Summarize changed files, new shot fields/defaults, audio graph routing behavior, and the verification commands/results (`npm run lint`, `npm run build`). Call out any behavior that could not be fully verified without real camera/mic hardware.

END PROMPT
