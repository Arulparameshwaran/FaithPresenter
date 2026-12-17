# FaithPresenter — Project Guide

Electron + React + Vite worship/bible presentation app. One control window
editors two programs — **Verses** (bible slides) and **Lyrics/Media** (layered
stage compositions) — and fullscreen **display** windows render whichever
program is on air.

## Process model

| Process | Files | Role |
|---|---|---|
| Main | `electron/main/main.js` | Owns both stores, all IPC, window creation, persistence, local media HTTP server |
| Preload | `electron/preload/preload.cjs` | Exposes `window.presenter`, `window.bibleApi`, `window.mediaApi`, `window.appApi` via contextBridge |
| Renderer | `src/` | Dumb consumers — windows subscribe to broadcast state and send intents |

State never lives in renderers: main-process stores are the single source of
truth and broadcast `presenter:state` / `media:state` to every window.

## Windows (`?window=` routes in `src/app/App.jsx`)

| Route | Component | Purpose |
|---|---|---|
| `control` | `ControlLayout` | The one editor window — top nav + menu bar + workspace tabs (Verses / Lyrics) |
| `display` | `DisplayLayout` | Fullscreen per monitor; shows bible canvas or media LIVE, crossfaded |
| `media` | `MediaLayout` | Lazy standalone media editor (via `media:focus` IPC only) |
| `media-preview` / `media-live` | `MediaStage` | Pop-out program monitors for OBS/window capture |

Window creation: `electron/windows/{controlWindow,displayWindow,mediaWindow}.js`.

## State stores (main process)

### `electron/state/presenterStore.js` — bible program
- `slide`: `{type:"verse"|"text", ...}` or `null` (black/idle screen)
- `settings`: fonts, colors, background (`bgType`/`bgColor`/`bgImage`), `idleScreen`, animations — persisted to `userData/display-settings.json`
- `history`, `browse` (idle book context) — session only
- Key methods: `setSlide()` (stamps `__seq`), `setSettings()`, `setBrowse()`, `clear()`
- **Always boots fresh**: slide `null`, no history

### `electron/state/mediaStore.js` — media program
- Two compositions: `preview` (draft) and `live` (program)
- Model: **LAYER** = track (position/visibility/order/name) owning **SHOTS** of
  mixed types (`image|video|text|audio|camera|mic`); exactly one shot per layer
  is `activeShot`. `flatLayer()` resolves the effective render shape.
- Shots carry geometry (`geom` x/y/w/h %), color grade (`brightness`,
  `contrast`, `saturate`, `hue`, `grayscale`, `sepia`, `invert`, `bgColor`),
  and crop (`cropTop/Right/Bottom/Left`) for visual types.
- Key methods: `addLayer`, `addEmptyLayer`, `updateLayer`, `removeLayer`,
  `duplicateLayer`, `moveLayer`, `addShot`, `duplicateShot`, `removeShot`,
  `moveShot`, `selectShot`, `updateShot`, `take()` (preview→live, bumps
  `takeSeq`), `clearLive()`, `setProgramActive()`, `setTransition()`,
  `restoreCompositions()` (display presets), `applyTimeUpdates()` (engine clock)
- **Always boots fresh**: empty 4-track deck, `programActive:false`;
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

## IPC surface (preload → main)

- `presenter:*` — getState, showVerse, showText, clear, setMode, setSettings,
  setBrowse, next/prev, listPresets/savePreset/deletePreset
- `bible:*` — getChapter, customVersions, import, localIndex, localChapter
- `media:*` — getState, layer/shot CRUD, take, clearLive, setProgramActive,
  setTransition, restoreCompositions, timeBatch, pickFile/pickText,
  openPreview/closePreview/openLive/closeLive/focusMedia/fullscreenLive
- `app:*` — quit, reload, minimize, toggleFullscreen, toggleAlwaysOnTop,
  getVersion (menu-bar window controls)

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
├─ HistoryPanel          session recall list
├─ TextPanel             custom title+lines slide editor
├─ MediaLayout (embedded) lyrics workspace — see below
└─ MediaEngine           always-mounted audio/clock authority (both comps)
```

### Media workspace — `src/app/layouts/media/`

```
MediaLayout              grid: MediaToolbar / stage row / LayerList deck
├─ MediaToolbar          Preview|Live edit seg, Transition+FX, TAKE LIVE,
│                        Clear Live, Keys, program switch, monitor pop-outs
├─ ShotProps             per-shot property editor (file, fit, transport,
│                        color grade, crop, text style, geometry, mic)
├─ LayerList             bottom deck — one band per layer, shot chips
│                        (drag reorder, type picker, per-layer settings bar)
├─ HotkeyEditor          modal to rebind hotkeys.js actions
├─ LevelMeter            vertical segmented dB meter strips (preview/live)
├─ MediaEngine           owns playback clocks → media:timeBatch ~4Hz;
│                        routes LIVE audio through audioBus "live" scope
└─ audioBus.js           WebAudio: live (gain→EQ→reverb→analyser→out) and
                        preview (gain→analyser→0-gain) scopes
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
| `programToggle` | L | verses↔lyrics ON AIR only |
| `workspaceToggle` | T | editor workspace Verses↔Lyrics |
| `panelCycle` | Y | side panels History→Text→Settings (verses) |
| `take` | Space | preview→live |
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
2. User hits TAKE → `mediaApi.take()` → `MediaStore.take()` copies
   preview→live, bumps `takeSeq` → broadcast → `MediaStage` plays the
   configured transition; `MediaEngine` keeps clocks ticking.
3. `L`/menu → `setProgramActive(true)` → `DisplayLayout` swaps
   `PresentationCanvas` → `MediaStage(live)` with the transition effect.
4. Persistence: stores auto-save (debounced) to `userData/*.json`; presets
   snapshot settings + compositions via `display-presets.json`.

## Commands

- `npm run dev` — Vite only (`?window=<type>` routes)
- `npm run start` — Vite + Electron desktop app
- `npm run lint` / `npm run build`
