# FaithPresenter

Electron + React + Vite worship/bible presentation app.

## Commands
- Dev: `npm run dev` (vite) — Electron loads `http://localhost:5173/?window=<type>`
- Desktop: `npm run start` (vite + electron)
- Lint: `npm run lint` · Build: `npm run build`

Note: if `ELECTRON_RUN_AS_NODE=1` is set in the environment (e.g. launched
from another Electron app), unset it before running `electron .`.

## Architecture
- `electron/state/presenterStore.js` — bible slides; broadcast as `presenter:state`
- `electron/state/mediaStore.js` — media/stage compositions (`preview`, `live`);
  broadcast as `media:state`. Model: LAYER = track (position, visibility,
  ordering) owning multiple SHOTS of MIXED types (each shot carries its own
  `type`: image/video/text/audio/camera/mic + payload). Exactly one shot per
  layer is active; `flatLayer()` resolves the active shot (its `type` wins)
  for renderers. `take()` copies preview → live; `takeSeq` drives transitions.
  Compositions always boot as the empty 4-track deck (saved layers are never
  restored on restart); `programActive` also boots false. `transition.type`
  (cut|fade|slide-*|wipe-*) drives BOTH take transitions and the Verses↔Lyrics
  program switch on displays. Display presets (Settings panel) snapshot
  settings + both compositions via `media:restoreCompositions`.
- Media control UI (`src/app/layouts/media/`): Wirecast-style grid — left
  "Shot properties" column, slim vertical audio visualizer strips flanking
  the PREVIEW | LIVE monitors, and a bottom "deck" of horizontal layer bands
  (top of stack first) whose shots are horizontal chips; clicking a chip
  activates it AND loads its props in the left column. `audioBus.js` has two
  scopes: `live` (analyser → destination) and `preview` (analyser → 0-gain →
  destination — must reach destination or the analyser is never pulled and
  reports zeros). Layers may have ZERO shots (`shots: []`, `activeShot:
  null`) — `normalizeLayer` preserves empty arrays; empty layers use
  `type:"audio"` so they render nothing until a shot is added. Any
  composition loaded with zero layers is seeded with 4 empty layer tracks;
  the deck's bottom "+ Add layer" button appends another (`addEmptyLayer`).
- `electron/services/mediaServer.js` — local HTTP server (Range + CORS) that
  exposes picked media files to renderers (`state.mediaBase`).
- Windows (`?window=`): `control` (bible + embedded lyrics/media workspace,
  toggled by the top-nav Verses|Lyrics tabs), `display` (fullscreen per
  monitor, shows bible canvas or media LIVE when `programActive`, with
  program-source transitions), `media` (lazy standalone editor via
  `media:focus`), `media-preview`, `media-live` (pop-out monitors).
- UI theme: design tokens in `src/shared/styles/variables.css` (deep navy dark
  + blue accent); shared control styles in `globals.css`; program transition
  keyframes in `src/app/layouts/transitions.css`.
- Renderer `src/app/layouts/mediaout/MediaStage.jsx` — shared 1920x1080 stage,
  scaled to fit; all windows are muted "slaves".
- `src/app/layouts/media/MediaEngine.jsx` + `audioBus.js` — control-window-only
  playback engine: owns clocks (reports `media:timeBatch` ~4Hz), routes LIVE
  audio through the `live` bus (gain → analyser → speakers) and PREVIEW audio
  through the silent `preview` bus (gain → analyser, no destination) so both
  visualizers show real audio. Program audio exists exactly once, in the
  control window.
