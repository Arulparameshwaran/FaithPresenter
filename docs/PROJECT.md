# FaithPresenter — Project Guide

Electron + React + Vite worship/bible presentation app. One control window
editors two programs — **Verses** (bible slides) and **Lyrics/Media** (layered
stage compositions) — and fullscreen **display** windows render whichever
program is on air.

## Process model

| Process | Files | Role |
|---|---|---|
| Main | `electron/main/main.js` | Owns both stores, all IPC, window creation, persistence, local media HTTP server |
| Preload | `electron/preload/preload.cjs` | Exposes `window.presenter`, `window.bibleApi`, `window.mediaApi`, `window.streamApi`, `window.appApi` via contextBridge |
| Renderer | `src/` | Dumb consumers — windows subscribe to broadcast state and send intents |

State never lives in renderers: main-process stores are the single source of
truth and broadcast `presenter:state` / `media:state` to every window.

## Windows (`?window=` routes in `src/app/App.jsx`)

| Route | Component | Purpose |
|---|---|---|
| `control` | `ControlLayout` | The one editor window — top nav + menu bar + workspace tabs (Verses / Lyrics) |
| `display` | `DisplayLayout program="auto"` | Fullscreen per monitor (max 2 screens); follows `state.displayProgram` — shows bible canvas or the selected live media program (localLive or streamLive), crossfaded |
| `stream` | `DisplayLayout program="streamLive"` | Stream-capture window; shows bible canvas or stream media program. Hidden fallback (`createStreamCaptureWindow()`) is the FFmpeg frame source; the user-toggleable `createStreamLiveWindow()` (`media:openStreamLive`/`media:closeStreamLive`, `state.windows.streamLive`) renders the same route visibly and doubles as the capture target while open |
| `media` | `MediaLayout` | Lazy standalone media editor (via `media:focus` IPC only) |
| `media-preview` / `media-live` / `media-stream` | `MediaStage` | Pop-out program monitors for OBS/window capture |

Window creation: `electron/windows/{controlWindow,displayWindow,mediaWindow}.js`.

## State stores (main process)

### `electron/state/presenterStore.js` — bible program
- `slide`: `{type:"verse"|"text", ...}` or `null` (black/idle screen)
- `settings`: fonts, colors, background (`bgType`/`bgColor`/`bgImage`), `idleScreen`, animations — persisted to `userData/display-settings.json`
- `history`, `browse` (idle book context) — session only
- Key methods: `setSlide()` (stamps `__seq`), `setSettings()`, `setBrowse()`, `clear()`
- **Always boots fresh**: slide `null`, no history

### `electron/state/mediaStore.js` — media program
- Four compositions: `preview` + `streamPreview` (one draft per live output)
  and `localLive` (physical displays) + `streamLive` (hidden stream capture).
  `take(localLive)` sources `preview`; `take(streamLive)` sources
  `streamPreview` (`DRAFT_FOR_LIVE`). `programs.localLive` /
  `programs.streamLive` independently choose media-vs-bible on each output.
- Model: **LAYER** = track (position/visibility/order/name) owning **SHOTS** of
  mixed types (`image|video|text|audio|camera|mic`); exactly one shot per layer
  is `activeShot`. `flatLayer()` resolves the effective render shape.
- Shots carry geometry (`geom` x/y/w/h %), color grade (`brightness`,
  `contrast`, `saturate`, `hue`, `grayscale`, `sepia`, `invert`, `bgColor`),
  and crop (`cropTop/Right/Bottom/Left`) for visual types.
- Key methods: `addLayer`, `addEmptyLayer`, `updateLayer`, `removeLayer`,
  `duplicateLayer`, `moveLayer`, `addShot`, `duplicateShot`, `removeShot`,
  `moveShot`, `selectShot`, `updateShot`, `take(comp)` (that output's draft→live, bumps that comp's `takeSeq`), `clearLive(comp)`,
  `setProgramActive(comp, active)`, `setTransition()`,
  `restoreCompositions()` (display presets), `applyTimeUpdates()` (engine clock)
- **Always boots fresh**: empty 4-track decks, both `programs` flags false;
  only `transition` and window flags restore. Persisted to
  `userData/media-settings.json` during the session.
- `transition.type`: `cut | fade | slide-{left,right,up,down} | wipe-{...}`
  + `durationMs` — drives BOTH take transitions and the Verses↔Lyrics
  program switch on displays.

## Services (`electron/services/`)

| File | Function |
|---|---|
| `mediaServer.js` | Local HTTP server (Range + CORS) exposing picked files as `state.mediaBase` |
| `mediaFiles.js` | `pickMediaFile(kind)`, `pickTextFile()` native dialogs |
| `apiBible.js` | `resolveBibleId()`, `getChapterVerses()` — online Bible API |
| `customBibles.js` | `listCustomBibles()`, `importBible()`, `readLocalIndex()`, `readLocalBook()` — user-imported JSON Bibles in `userData/bibles/` |
| `songs.js` | User song library in `userData/songs.json` |
| `streamService.js` | YouTube Live FFmpeg lifecycle (states, retries, progress parsing, sanitization) |
| `streamCredentials.js` | safeStorage-encrypted stream key in `userData/stream-credentials.json` |
| `streamSources.js` | Stream settings validation + FFmpeg arg builders + program frame pump |
| `ffmpeg.js` | Shared FFmpeg executable discovery |

## IPC surface (preload → main)

- `presenter:*` — getState, showVerse, showText, clear, setMode, setSettings,
  setBrowse, next/prev, listPresets/savePreset/deletePreset
- `bible:*` — getChapter, customVersions, import, localIndex, localChapter
- `media:*` — getState, layer/shot CRUD, take, clearLive, setProgramActive,
  setTransition, restoreCompositions, timeBatch, pickFile/pickText,
  openPreview/closePreview/openLive/closeLive/focusMedia/fullscreenLive
- `app:*` — quit, reload, minimize, toggleFullscreen, toggleAlwaysOnTop,
  getVersion (menu-bar window controls)
- `stream:*` — getStatus, saveKey, removeKey, saveSettings, start, stop;
  `stream:status` push broadcasts. Control ops are sender-guarded to the
  control/media windows; status is readable everywhere but carries no key
  material (masked last-4 hint only)

## Renderer component tree

### Control window — `src/app/layouts/control/`

```
ControlLayout            grid: nav / menu / contextual bar / content / status
├─ Toolbar               top nav: brand, Verses|Lyrics tabs, ON AIR badge, Settings
├─ AppMenu               menu bar: File · Program · View · Window · Help
├─ VersesBar             verses contextual bar: translation, History/Text/Display,
│                        Clear, live-status pill
├─ Sidebar               OT/NT book list (sticky group headers)
├─ ChapterPanel          chapter chip grid
├─ VersesPanel           verse cards; click = showVerse()
├─ StatusBar             translation · location · now-showing chip
├─ SettingsPanel         display settings + presets (slides, fonts, colors,
│                        background, idle screen, animations, bible imports)
│                        + Stream tab (YouTube Live key/quality/start-stop)
├─ HistoryPanel          session recall list
├─ TextPanel             custom title+lines slide editor
├─ MediaLayout (embedded) lyrics workspace — see below
└─ MediaEngine           always-mounted audio/clock authority (all comps)
```

### Media workspace — `src/app/layouts/media/`

```
MediaLayout              grid: props/mixer/songs column / stage row / LayerList deck
├─ monitors              PREVIEW | LOCAL LIVE | STREAM LIVE, each with its own
│                        meter strip, edit target, take/clear/program controls
├─ ShotProps             per-shot property editor (file, fit, transport,
│                        color grade, crop, text style, geometry, mic)
├─ LayerList             bottom deck — one band per layer, shot chips
│                        (drag reorder, type picker, per-layer settings bar)
├─ HotkeyEditor          modal to rebind hotkeys.js actions
├─ LevelMeter            vertical segmented dB meter strips (preview/streamPreview/localLive/streamLive)
├─ MediaEngine           owns playback clocks → media:timeBatch ~4Hz;
│                        routes each live output through its own audioBus scope
└─ audioBus.js           WebAudio: preview + streamPreview + localLive + streamLive scopes
                        (program buses feed meters/stream tap; one monitor gate
                        chooses what the operator hears)
```

### Stage renderer — `src/app/layouts/mediaout/` (shared by all windows)

```
MediaStage               1920×1080 stage scaled to fit; take transitions
├─ StageLayer            one layer: geometry box, lookFilter()/lookClip()/
│                        lookStyle() color grade + crop + frame FX
│                        (blur/rotate/flip/radius/vignette), shot×track
│                        opacity, MediaVisual (img/video), TextVisual
│                        (plain/LRC/scroll/ticker), CameraLayer,
│                        audio/mic layers
├─ KeyedMedia            opt-in WebGL chroma keyer (image/video/camera);
│                        mounts only when shot.chromaKey.enabled, ~30fps
├─ useMediaSync          drift-corrects media elements to engine clock
└─ textUtils             parseLrc, cueIndexAt, outlineShadow, textFontStack
```

### Display window — `src/app/layouts/display/`

```
DisplayLayout            programLive ? MediaStage(live) : PresentationCanvas,
                         animated swap via transitions.css classes
PresentationCanvas       bible slide renderer: auto-fit verse text,
                         slide in/out transitions, BibleIdleBook idle page
BibleIdleBook            animated book-flip idle screen
```

## Hotkeys (`src/app/layouts/media/hotkeys.js`)

Rebindable via ⌨ Keys editor; stored in `localStorage["fp-media-hotkeys"]`.
Global (ControlLayout) + media (MediaLayout) actions share one map:

| Action | Default | Scope |
|---|---|---|
| `programToggle` | L | program verses↔media on all enabled outputs (Local + Stream Live) |
| `workspaceToggle` | T | editor workspace Verses↔Lyrics |
| `panelCycle` | Y | side panels History→Text→Settings (verses) |
| `take` | Space | selected output's draft→that live output |
| `duplicateShot` | D | — |
| `deleteShot` | Del | — |
| `duplicateLayer` | — | — |
| `prevShot` / `nextShot` | [ / ] | shot nav |
| Esc (fixed) | — | clear screens |

Arrow keys nudge selected shot geometry (Shift=×10) in the media workspace.

## Styling system

- `src/shared/styles/variables.css` — design tokens: deep-navy dark palette,
  blue accent, semantic colors, spacing/radii/shadows, bar heights
- `globals.css` — font stack, control defaults, focus rings, accent form controls
- `index.css` — slim themed scrollbars app-wide
- `src/app/layouts/transitions.css` — shared program-transition keyframes
  (`tr-fade-in`, `tr-slide-*`, `tr-wipe-*`)
- Per-component `*.module.css` files; media workspace shares
  `MediaLayout.module.css` across all its components

## Data flow (typical)

1. User clicks a verse → `VersesPanel` → `presenter.showVerse()` →
   `PresenterStore.setSlide()` → broadcast → `PresentationCanvas` animates it
   on every display window.
2. User hits TAKE on an output → `mediaApi.take(comp)` → `MediaStore.take(comp)`
   copies that output's draft→live, bumps only that comp's `takeSeq` →
   broadcast → that `MediaStage` plays the configured transition;
   `MediaEngine` keeps that output's clocks ticking.
3. `L`/menu or the output's Media/Verses button → `setProgramActive(comp, true)`
   → that `DisplayLayout` swaps `PresentationCanvas` → `MediaStage(comp)`
   with the transition effect; the other output is unchanged.
4. Persistence: stores auto-save (debounced) to `userData/*.json`; presets
   snapshot settings + compositions via `display-presets.json`.

## Commands

- `npm run dev` — Vite only (`?window=<type>` routes)
- `npm run start` — Vite + Electron desktop app
- `npm run lint` / `npm run build`
