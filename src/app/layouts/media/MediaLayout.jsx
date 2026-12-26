import { useEffect, useMemo, useRef, useState } from "react";
import { useMediaState, mediaApi, isLiveComp, isDraftComp, programOnAir, COMP_LABELS, draftForLiveOutput, outputEnabled, enabledLiveComps } from "../../../shared/media";
import { useStreamState } from "../../../shared/stream";
import { localOutputStatus, streamOutputStatus } from "../../../shared/outputStatus";
import MediaStage from "../mediaout/MediaStage";
import LevelMeter from "./LevelMeter";
import * as bus from "./audioBus";
import { TransitionControls, LiveDock, OutputSelector, StatusChip } from "./MonitorDock";
import LayerList from "./LayerList";
import ShotProps from "./ShotProps";
import MixerTab from "./MixerTab";
import SongsPanel from "./SongsPanel";
import HotkeyEditor from "./HotkeyEditor";
import { actionForCode, useHotkeys } from "./hotkeys";
import styles from "./MediaLayout.module.css";

const fmtTime = (s) => {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

const PROPS_W_KEY = "fp-props-width";
const PROPS_W_MIN = 220;
const PROPS_W_MAX = 560;
const MON_RATIO_KEY = "fp-monitor-ratio";
const MON_MIN_W = 200; // px — preview monitor keeps at least this much width
const LIVE_GROUP_MIN_W = 520; // px — local + stream monitors and their meters

function loadPropsWidth() {
  try {
    const v = Number(localStorage.getItem(PROPS_W_KEY));
    return Number.isFinite(v) && v > 0 ? v : 320;
  } catch {
    return 320;
  }
}

function loadMonitorRatio() {
  try {
    const v = Number(localStorage.getItem(MON_RATIO_KEY));
    return Number.isFinite(v) && v > 0 && v < 1 ? v : 0.5;
  } catch {
    return 0.5;
  }
}

const isMediaShot = (s) =>
  s && (s.type === "video" || s.type === "audio") && s.media?.path;

/**
 * Transport strip under the PREVIEW monitor: play/pause, scrub position,
 * time and loop for the selected media shot — or the topmost media shot
 * when nothing is selected. Preview plays its own clock Wirecast-style
 * (monitor it via the headphone toggle on its meter strip); Take carries
 * the position to live. Patches always target the selected output's draft composition.
 */
function PreviewTransport({ state, comp, selShot, onPatch }) {
  const layers = state?.[comp]?.layers || [];
  let layer = null;
  let shot = null;
  if (selShot?.layerId) {
    const l = layers.find((x) => x.id === selShot.layerId);
    const s =
      l?.shots?.find((x) => x.id === selShot.shotId) ||
      l?.shots?.find((x) => x.id === l.activeShot);
    if (isMediaShot(s)) {
      layer = l;
      shot = s;
    }
  }
  if (!shot) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const s = l.shots?.find((x) => x.id === l.activeShot) || l.shots?.[0];
      if (isMediaShot(s)) {
        layer = l;
        shot = s;
        break;
      }
    }
  }
  if (!shot) return null;

  const pb = shot.playback || {};
  const dur = pb.duration || 0;
  const inPt = Math.max(0, pb.in || 0);
  const outPt = pb.out > 0 ? Math.min(pb.out, dur || pb.out) : 0;
  const max = outPt > 0 ? outPt : dur > 0 ? dur : 100;
  const clampT = (t) => Math.min(Math.max(t || 0, inPt), max);
  const patch = (p) => onPatch(layer.id, shot.id, p);
  // Rendered inside the preview monitor's .monitorBar footer — the parent
  // bar owns the click-stop so monitor select doesn't fire.
  return (
    <div className={styles.transport}>
        <button
          className={styles.btn}
          onClick={() => patch({ playback: { playing: !pb.playing } })}
          title={pb.playing ? "Pause preview" : "Play preview"}
        >
          {pb.playing ? "❚❚" : "▶"}
        </button>
        <span className={styles.time} title={`${shot.name || "Media"} — preview position`}>
          {fmtTime(pb.time)} / {fmtTime(dur)}
        </span>
        <input
          type="range"
          min={inPt}
          max={max}
          step={0.1}
          value={clampT(pb.time)}
          title="Preview position — plays in preview, takes to live on Take"
          onChange={(e) => patch({ playback: { time: Number(e.target.value) } })}
        />
        <select
          value={shot.playbackRate ?? 1}
          onChange={(e) => patch({ playbackRate: Number(e.target.value) })}
          title="Preview playback speed — audio is muted off 1×"
          className={styles.dockSelect}
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
            <option key={r} value={r}>
              {r}×
            </option>
          ))}
        </select>
        <label className={styles.chk} title="Loop preview playback">
          <input
            type="checkbox"
            checked={!!pb.loop}
            onChange={(e) => patch({ playback: { loop: e.target.checked } })}
          />
          loop
        </label>
    </div>
  );
}

/**
 * Wirecast-style "monitor audio" headphone button for one meter strip.
 * Only one scope is monitored at a time — clicking the active scope mutes
 * all local monitoring; clicking the other scope switches to it. The
 * choice persists (localStorage) and never affects what's on air.
 */
function MonitorAudioButton({ scope }) {
  const [mon, setMon] = useState(() => bus.getMonitorScope());
  const on = mon === scope;
  const scopeName =
    scope === "localLive"
      ? "local live"
      : scope === "streamLive"
        ? "stream live"
        : scope === "streamPreview"
          ? "stream preview"
          : scope === "preview"
            ? "preview"
            : scope;
  const toggle = () => {
    const next = on ? "" : scope;
    bus.setMonitorScope(next);
    setMon(next);
  };
  return (
    <button
      className={styles.vizMonitor}
      data-on={on || undefined}
      onClick={toggle}
      title={
        on
          ? `Monitoring ${scopeName} — click to mute`
          : `Monitor ${scopeName} audio (switches monitoring away from the other outputs)`
      }
    >
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 14v-2a9 9 0 0 1 18 0v2" />
        <path d="M21 14a4 4 0 0 1-4 4h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 14a4 4 0 0 0 4 4h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
      </svg>
    </button>
  );
}

function Monitor({ label, tone, onAir, status, editing, onSelect, footer, children }) {
  return (
    <div
      className={`${styles.monitor} ${styles[`monitor_${tone}`]} ${editing ? styles.monitorActive : ""}`}
      onClick={onSelect}
      title="Click to edit this composition"
    >
      <div className={styles.monitorLabel}>
        <span className={styles.monitorTag} data-tone={tone}>{label}</span>
        <StatusChip status={status} />
        {onAir && <span className={styles.onAir}>ON AIR</span>}
      </div>
      <div className={styles.screen}>{children}</div>
      {footer}
    </div>
  );
}

export default function MediaLayout({ embedded = false }) {
  const state = useMediaState();
  const streamState = useStreamState();
  const [editing, setEditing] = useState("preview"); // which composition the panels edit
  // Which live output the right-hand monitor shows/edits. Independent of
  // displayProgram — the physical projectors are routed separately via the
  // "On screen" button in the output bar (displayProgram). livePick is the
  // operator's choice; liveTarget falls back to an enabled output when the
  // pick (or the persisted store target) was disabled for this session.
  const [livePick, setLivePick] = useState("localLive");
  const liveTarget = outputEnabled(state, livePick)
    ? livePick
    : outputEnabled(state, state?.liveTarget)
      ? state.liveTarget
      : enabledLiveComps(state)[0] || "localLive";
  const liveTargetRef = useRef(liveTarget);
  const [selShot, setSelShot] = useState(null); // { layerId, shotId }
  const [paneTab, setPaneTab] = useState("props"); // props | mixer | songs — left column tabs
  const api = mediaApi();

  const comp = state?.[editing];
  const layers = useMemo(() => comp?.layers || [], [comp?.layers]);
  const liveTone = liveTarget === "streamLive" ? "stream" : "live";
  const liveStatus =
    liveTarget === "streamLive"
      ? streamOutputStatus(streamState)
      : localOutputStatus(state, liveTarget);
  // Each live output has its OWN draft: preview feeds Local Live,
  // streamPreview feeds Stream Live (in stream-mirror mode streamLive
  // shares the preview draft). The output selector swaps which draft the
  // PREVIEW monitor shows and which draft the editor modifies.
  const draftComp = draftForLiveOutput(state, liveTarget);

  const selLayer = layers.find((l) => l.id === selShot?.layerId) || null;
  const selShotObj = selShot
    ? selLayer?.shots?.find((s) => s.id === (selShot.shotId || selLayer.activeShot))
    : null;


  // Bottom "+ Add layer" — new track lands at the bottom of the stack and is
  // numbered by its position from the top, matching the band badges.
  const addLayer = async () => {
    if (!api) return;
    const { layerId } = await api.addEmptyLayer(editing, `Layer ${layers.length + 1}`);
    setSelShot({ layerId, shotId: null });
  };

  const addShot = async (layerId, type) => {
    if (!api) return;
    if (type === "image" || type === "video" || type === "audio" || type === "ppt") {
      const file = await api.pickFile(type);
      if (!file) return;
      const shotId = await api.addShot(editing, layerId, {
        type,
        media: { path: file.path, name: file.name, kind: file.kind || type },
      });
      setSelShot({ layerId, shotId });
      return;
    }
    // Text shots behave like song lyrics: full-stage box, centered, and
    // "fill" auto-fit so the box edges scale the text itself.
    const shotId = await api.addShot(
      editing,
      layerId,
      type === "text"
        ? {
            type,
            fontSize: 100, // fill-mode reference: 100 = exactly fit the box
            autoFit: "fill",
            align: "center",
            valign: "middle",
            geom: { x: 0, y: 0, w: 100, h: 100 },
          }
        : { type }
    );
    setSelShot({ layerId, shotId });
  };

  // OS file drops onto a layer band: each supported file becomes a shot
  // (type resolved from its extension — image/video/audio/ppt). index
  // inserts the shots at that position in the layer's shot list; null
  // appends. The last added shot stays active, like the + Shot picker.
  const dropFilesToLayer = async (layerId, files, index = null) => {
    if (!api || !Array.isArray(files) || files.length === 0) return;
    let lastId = null;
    let insertAt = index;
    for (const f of files) {
      const shotId = await api.addShot(editing, layerId, {
        type: f.type,
        name: (f.name || "").replace(/\.[^.]+$/, ""),
        media: { path: f.path, name: f.name, kind: f.type },
      });
      if (!shotId) continue;
      if (insertAt != null) {
        api.moveShot(editing, layerId, shotId, layerId, insertAt);
        insertAt += 1;
      }
      lastId = shotId;
    }
    if (lastId) {
      setSelShot({ layerId, shotId: lastId });
      setPaneTab("props");
    }
  };

  // Songs → stage: sections become text shots in PREVIEW, so Take advances
  // through the lyrics like any other deck. linesPerShot === 0 keeps one
  // shot per section; a positive value splits EACH section independently
  // into chunks of that many lines (a 5-line section at 2/shot becomes
  // 2 + 2 + 1 — the short last shot never pulls lines from another section).
  // layout "bottom" renders each shot as a news-style lower third bar at
  // the bottom of the stage (leaving the rest of the screen clear for
  // video/camera layers); "full" is the centered full-stage lyric.
  // section === null sends every section. dest comes from the Songs panel's
  // guided dialog:
  //   {kind:"new", index, name?}   — fresh layer (name, default "Songs")
  //                                  inserted at that stack position
  //                                  (0 = bottom)
  //   {kind:"layer", layerId, mode} — an existing layer; mode "append" adds
  //                                  shots, "replaceText" first removes
  //                                  that layer's existing text shots
  //   null / anything else         — reuse the "Songs" layer or create one
  //                                  at the bottom of the stack
  const sendSongToPreview = async (song, section = null, dest = null, linesPerShot = 0, layout = "full") => {
    if (!api?.addShot) return;
    const draftLayers = state?.[draftComp]?.layers || [];
    let layerId = null;
    if (dest?.kind === "layer") {
      const layer = draftLayers.find((l) => l.id === dest.layerId);
      if (layer) {
        layerId = layer.id;
        if (dest.mode === "replaceText") {
          const removed = new Set();
          for (const s of layer.shots || []) {
            if (s.type === "text") {
              // removeShot is fire-and-forget; IPC ordering guarantees the
              // removals are processed before the addShot invokes below.
              api.removeShot(draftComp, layerId, s.id);
              removed.add(s.id);
            }
          }
          if (removed.size > 0) {
            // Round-trip so the removals are applied before we add shots.
            await api.getState?.();
            const sid = selShot?.shotId || layer.activeShot;
            if (selShot?.layerId === layerId && sid && removed.has(sid)) {
              setSelShot(null);
            }
          }
        }
      }
      // Target layer was deleted since the dialog — fall back to create.
    }
    if (!layerId) {
      if (dest?.kind === "new") {
        const { layerId: nid } = await api.addEmptyLayer(
          draftComp,
          dest.name || "Songs",
          dest.index ?? null
        );
        layerId = nid;
      } else {
        layerId = draftLayers.find(
          (l) => (l.name || "").toLowerCase() === "songs"
        )?.id;
        if (!layerId) {
          const { layerId: nid } = await api.addEmptyLayer(draftComp, "Songs");
          layerId = nid;
        }
      }
    }
    const targets = section ? [section] : song.sections || [];
    const chunkSize = Math.max(0, Math.floor(Number(linesPerShot) || 0));
    const bottomBar = layout === "bottom";
    const shotStyle = bottomBar
      ? {
          // News-style lower third: full-width dark bar at the bottom of the
          // 1920x1080 stage, centered, shrunk to fit if a line wraps.
          fontSize: 52,
          autoFit: true,
          align: "center",
          valign: "middle",
          lineHeight: 1.25,
          letterSpacing: 0,
          boxBg: true,
          boxColor: "rgba(0, 0, 0, 0.78)",
          outline: false,
          shadow: false,
          geom: { x: 0, y: 78, w: 100, h: 22 },
        }
      : {
          // Full-screen lyrics: text sits directly on the stage with no box
          // bounds, and "fill" auto-fit scales the lyrics to the screen —
          // dragging the (full-screen) box edges still resizes text.
          fontSize: 100,
          autoFit: "fill",
          align: "center",
          valign: "middle",
          geom: { x: 0, y: 0, w: 100, h: 100 },
        };
    let lastShotId = null;
    for (const s of targets) {
      const lines = s.lines || [];
      if (lines.length === 0) continue;
      // Chunk within the section only — never across section boundaries.
      const chunks = [];
      if (chunkSize > 0) {
        for (let i = 0; i < lines.length; i += chunkSize) {
          chunks.push(lines.slice(i, i + chunkSize));
        }
      } else {
        chunks.push(lines);
      }
      for (let i = 0; i < chunks.length; i++) {
        // No `title` — the song name must not render on screen; only the
        // lyrics.
        const suffix = chunks.length > 1 ? ` (${i + 1}/${chunks.length})` : "";
        lastShotId = await api.addShot(draftComp, layerId, {
          type: "text",
          name: `${song.title} — ${s.label}${suffix}`,
          text: chunks[i].join("\n"),
          ...shotStyle,
        });
      }
    }
    if (lastShotId) {
      api.selectShot(draftComp, layerId, lastShotId);
      setEditing(draftComp);
      setSelShot({ layerId, shotId: lastShotId });
      setPaneTab("props");
    }
  };
  const [keysOpen, setKeysOpen] = useState(false);
  const hotkeys = useHotkeys();
  // AutoLive (Wirecast): opt-in mode where activating a shot in Preview
  // takes the composition live immediately. Off by default — with it on,
  // every deck/monitor click is a program action, not just a selection.
  const [autoLive, setAutoLive] = useState(() => {
    try {
      return localStorage.getItem("fp-autolive") === "1";
    } catch {
      return false;
    }
  });
  const autoLiveRef = useRef(autoLive);
  useEffect(() => {
    autoLiveRef.current = autoLive;
  }, [autoLive]);
  const toggleAutoLive = (e) => {
    const v = e.target.checked;
    setAutoLive(v);
    autoLiveRef.current = v;
    try {
      localStorage.setItem("fp-autolive", v ? "1" : "0");
    } catch {
      /* storage blocked */
    }
  };

  // "On screen" button: cycles the physical displays through LOCAL LIVE →
  // STREAM LIVE → SELECTED (follow the output being edited here). The label
  // always shows the current routing state.
  const displayProgram = ["localLive", "streamLive", "selected"].includes(state?.displayProgram)
    ? state.displayProgram
    : "localLive";
  const cycleDisplayProgram = () => {
    // Cycle through the outputs enabled this session, then "selected".
    const order = [...enabledLiveComps(state), "selected"];
    api?.setDisplayProgram(order[(order.indexOf(displayProgram) + 1) % order.length]);
  };

  // Output selector: pick which live output the right-hand monitor shows.
  // The editor always targets that output's DRAFT (preview -> Local Live,
  // streamPreview -> Stream Live) — live compositions change only through
  // Take/Clear, never by editing them directly. Preview stays reachable
  // via its own monitor.
  const selectOutput = (comp) => {
    if (comp !== "localLive" && comp !== "streamLive") return;
    if (!outputEnabled(state, comp)) return;
    setLivePick(comp);
    liveTargetRef.current = comp;
    api?.setLiveTarget(comp);
    setEditing(draftForLiveOutput(state, comp));
    // Shot/layer ids are per-composition — a selection from the other
    // output's deck would not resolve here.
    setSelShot(null);
  };

  // Keep the pick/editing target in sync with the effective liveTarget:
  // disabling the selected output (or the persisted target) falls back to
  // an enabled one, and the editor always shows that output's draft.
  // Adjust-state-during-render (same pattern as DisplayLayout's transition
  // swap) — these are derived-state corrections, not effects.
  const [prevLive, setPrevLive] = useState(liveTarget);
  if (prevLive !== liveTarget) {
    setPrevLive(liveTarget);
    if (livePick !== liveTarget) setLivePick(liveTarget);
  }
  const [prevDraft, setPrevDraft] = useState(draftComp);
  if (prevDraft !== draftComp) {
    setPrevDraft(draftComp);
    setEditing(draftComp);
  }
  useEffect(() => {
    liveTargetRef.current = liveTarget;
  }, [liveTarget]);

  // Shared shot-activation path for the deck, monitors and hotkeys.
  const handleSelectShot = (compName, layerId, shotId) => {
    api?.selectShot(compName, layerId, shotId);
    setSelShot({ layerId, shotId });
    if (isDraftComp(compName) && autoLiveRef.current) api?.take(liveTargetRef.current);
  };

  // The hotkey editor is launched from the app menu (View → Rebind…)
  // via this window event — the standalone media window has no menu, so
  // it simply never fires there.
  useEffect(() => {
    const open = () => setKeysOpen(true);
    window.addEventListener("fp:open-keys", open);
    return () => window.removeEventListener("fp:open-keys", open);
  }, []);
  const [propsW, setPropsW] = useState(loadPropsWidth);
  const [monRatio, setMonRatio] = useState(loadMonitorRatio);
  const previewWrapRef = useRef(null);
  const liveWrapRef = useRef(null);

  // Drag-resize the PREVIEW|LIVE split; ratio persists across restarts.
  const onMonResizeDown = (e) => {
    e.preventDefault();
    const pw = previewWrapRef.current;
    const lw = liveWrapRef.current;
    if (!pw || !lw) return;
    const left = pw.getBoundingClientRect().left;
    const total = lw.getBoundingClientRect().right - left;
    if (total <= MON_MIN_W + LIVE_GROUP_MIN_W) return;
    const move = (ev) => {
      const w = Math.max(
        MON_MIN_W,
        Math.min(total - LIVE_GROUP_MIN_W, ev.clientX - left)
      );
      setMonRatio(w / total);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setMonRatio((r) => {
        try {
          localStorage.setItem(MON_RATIO_KEY, String(+r.toFixed(4)));
        } catch {
          /* storage blocked */
        }
        return r;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Drag-resize the Shot properties column; width persists across restarts.
  const onPropsResizeDown = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = propsW;
    const move = (ev) =>
      setPropsW(Math.max(PROPS_W_MIN, Math.min(PROPS_W_MAX, startW + ev.clientX - startX)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPropsW((w) => {
        try {
          localStorage.setItem(PROPS_W_KEY, String(Math.round(w)));
        } catch {
          /* storage blocked */
        }
        return w;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Rebindable hotkeys (see hotkeys.js / HotkeyEditor) + arrow-key nudge.
  // Everything is ignored while typing in fields.
  useEffect(() => {
    const onKey = (e) => {
      if (keysOpen) return; // hotkey editor modal captures its own keys
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
      const action = !e.repeat ? actionForCode(hotkeys, e.code) : null;
      if (action) {
        e.preventDefault();
        // A focused <button> would also fire its click on Space key-up —
        // blur it so hotkeys never double-trigger a control.
        if (e.target instanceof HTMLButtonElement) e.target.blur();
        const layer = layers.find((l) => l.id === selShot?.layerId) || null;
        const shotId = selShot?.shotId || layer?.activeShot || null;
        switch (action) {
          case "take": {
            const target = liveTargetRef.current;
            const shot = shotId ? layer?.shots?.find((s) => s.id === shotId) : null;
            const isMediaShot =
              shot &&
              (shot.type === "video" || shot.type === "audio") &&
              shot.media?.path;
            if (!isMediaShot) {
              api?.take(target);
              break;
            }
            if (isLiveComp(editing)) {
              // Space while editing a live output on a media shot = transport:
              // pause/resume playback on THAT output (never takes).
              api?.updateShot(editing, layer.id, shot.id, {
                playback: { playing: !shot.playback?.playing },
              });
            } else {
              // Preview: Space always TAKES to the selected output. Media
              // shots resume playing there after the take.
              api?.take(target);
              api?.updateShot(target, layer.id, shot.id, {
                playback: { playing: true },
              });
            }
            break;
          }
          case "duplicateShot":
            if (layer && shotId) api?.duplicateShot(editing, layer.id, shotId);
            break;
          case "deleteShot":
            if (layer && shotId) {
              api?.removeShot(editing, layer.id, shotId);
              setSelShot(null);
            }
            break;
          case "duplicateLayer":
            if (layer) api?.duplicateLayer(editing, layer.id);
            break;
          case "prevShot":
          case "nextShot": {
            const shots = layer?.shots || [];
            if (!layer || shots.length === 0) break;
            const cur = shots.findIndex((s) => s.id === shotId);
            const dir = action === "nextShot" ? 1 : -1;
            const i =
              cur < 0
                ? dir === 1
                  ? 0
                  : shots.length - 1
                : (cur + dir + shots.length) % shots.length;
            api?.selectShot(editing, layer.id, shots[i].id);
            setSelShot({ layerId: layer.id, shotId: shots[i].id });
            if (isDraftComp(editing) && autoLiveRef.current) api?.take(liveTargetRef.current);
            break;
          }
          default:
            break;
        }
        return;
      }
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || !selShot?.layerId || !api) return;
      e.preventDefault();
      const step = (e.shiftKey ? 10 : 1) * (e.repeat ? 2 : 1);
      const layer = layers.find((l) => l.id === selShot.layerId);
      if (!layer || layer.locked) return;
      const nx = Math.max(0, Math.min(100 - (layer.w ?? 100), (layer.x ?? 0) + dir[0] * step));
      const ny = Math.max(0, Math.min(100 - (layer.h ?? 100), (layer.y ?? 0) + dir[1] * step));
      // Move the active shot's own box when it has geometry types, so nudging
      // realigns that shot independently of the layer track and sibling shots.
      const shot = layer.shots?.find((s) => s.id === layer.activeShot) || layer.shots?.[0];
      const shotType = shot?.type || layer.type;
      if (shot && ["image", "video", "text", "camera", "crowd", "ppt"].includes(shotType)) {
        const g = shot.geom || layer;
        api.updateShot(editing, layer.id, shot.id, {
          geom: {
            x: Math.max(0, Math.min(100 - (g.w ?? 100), (g.x ?? 0) + dir[0] * step)),
            y: Math.max(0, Math.min(100 - (g.h ?? 100), (g.y ?? 0) + dir[1] * step)),
            w: g.w ?? 100,
            h: g.h ?? 100,
          },
        });
      } else {
        api.updateLayer(editing, layer.id, { x: nx, y: ny });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [api, editing, layers, selShot, hotkeys, keysOpen]);

  return (
    <div
      className={styles.layout}
      style={embedded ? { height: "100%", width: "100%", minHeight: 0 } : undefined}
    >
      <HotkeyEditor open={keysOpen} onClose={() => setKeysOpen(false)} />

      <div className={styles.stageRow}>
        <aside className={styles.propsCol} style={{ width: propsW }}>
          <div className={styles.paneHead}>
            <div className={styles.paneTitle}>
              {paneTab === "songs" ? "Songs" : paneTab === "mixer" ? "Mixer" : "Shot Editor"}
            </div>
            <div className={styles.paneTabs}>
              <button
                className={`${styles.paneTab} ${paneTab === "props" ? styles.paneTabActive : ""}`}
                onClick={() => setPaneTab("props")}
              >
                Props
              </button>
              <button
                className={`${styles.paneTab} ${paneTab === "mixer" ? styles.paneTabActive : ""}`}
                onClick={() => setPaneTab("mixer")}
              >
                Mixer
              </button>
              <button
                className={`${styles.paneTab} ${paneTab === "songs" ? styles.paneTabActive : ""}`}
                onClick={() => setPaneTab("songs")}
              >
                Songs
              </button>
            </div>
          </div>
          <div className={styles.propsBody}>
            {paneTab === "songs" ? (
              <SongsPanel
                onSendToStage={sendSongToPreview}
                layers={state?.[draftComp]?.layers}
              />
            ) : paneTab === "mixer" ? (
              <MixerTab
                comp={editing}
                layers={layers}
                onPatchShot={(layerId, shotId, p) => api?.updateShot(editing, layerId, shotId, p)}
                onSelectShot={(layerId, shotId) => {
                  handleSelectShot(editing, layerId, shotId);
                  setPaneTab("props");
                }}
              />
            ) : selShotObj ? (
              <ShotProps
                shot={selShotObj}
                layers={layers}
                layer={selLayer}
                comp={editing}
                onPatch={(p) => api?.updateShot(editing, selLayer.id, selShotObj.id, p)}
              />
            ) : (
              <div className={styles.empty}>
                {selLayer
                  ? "Pick a shot in the layer deck below"
                  : "Click a shot to activate it and edit its properties"}
              </div>
            )}
          </div>
        </aside>

        <div
          className={styles.colResize}
          style={{ left: `calc(var(--spacing-md) + ${propsW}px)` }}
          onPointerDown={onPropsResizeDown}
          title="Drag to resize"
        />

        <div className={styles.vizStrip}>
          <div className={styles.vizLabel} data-tone={draftComp === "streamPreview" ? "stream" : "preview"}>{draftComp === "streamPreview" ? "STREAM PREVIEW" : "PREVIEW"}</div>
          <LevelMeter scope={draftComp} />
          <MonitorAudioButton scope={draftComp} />
        </div>

        <div
          ref={previewWrapRef}
          className={styles.monitorWrap}
          style={{ flexGrow: monRatio }}
        >
        <Monitor
          label={COMP_LABELS[draftComp] || "PREVIEW"}
          tone={draftComp === "streamPreview" ? "stream" : "preview"}
          editing={editing === draftComp}
          onSelect={() => setEditing(draftComp)}
          footer={
            <div className={styles.monitorBar} onClick={(e) => e.stopPropagation()}>
              <PreviewTransport
                state={state}
                comp={draftComp}
                selShot={selShot}
                onPatch={(layerId, shotId, p) =>
                  api?.updateShot(draftComp, layerId, shotId, p)
                }
              />
              <label
                className={styles.chk}
                title="AutoLive — selecting a shot in Preview takes the selected output immediately"
              >
                <input type="checkbox" checked={autoLive} onChange={toggleAutoLive} />
                AutoLive
              </label>
              <TransitionControls state={state} />
            </div>
          }
        >
          <MediaStage
            composition={draftComp}
            fit="fill"
            editable={editing === draftComp}
            selectedShot={editing === draftComp ? selShot : null}
            onPatchGeom={(id, geom, shotId) =>
              shotId
                ? api?.updateShot(editing, id, shotId, { geom })
                : api?.updateLayer(editing, id, geom)
            }
            onSelectShot={(layerId, shotId) => handleSelectShot(draftComp, layerId, shotId)}
          />
        </Monitor>
        </div>

        <div
          className={styles.monResize}
          onPointerDown={onMonResizeDown}
          title="Drag to resize preview / outputs"
        />

        <div
          ref={liveWrapRef}
          className={styles.liveGroup}
          style={{ flexGrow: 1 - monRatio }}
        >
          <OutputSelector
            state={state}
            streamState={streamState}
            liveTarget={liveTarget}
            displayProgram={displayProgram}
            onToggleDisplay={cycleDisplayProgram}
            onSelect={selectOutput}
          />
          <div className={styles.liveBody}>
            <div className={styles.monitorWrap}>
              <Monitor
                label={COMP_LABELS[liveTarget] || liveTarget}
                tone={liveTone}
                onAir={programOnAir(state, liveTarget)}
                status={liveStatus}
                editing={false}
                onSelect={() => setEditing(draftComp)}
                footer={<LiveDock comp={liveTarget} state={state} />}
              >
                <MediaStage
                  composition={liveTarget}
                  fit="fill"
                  editable={false}
                  selectedShot={null}
                  onPatchGeom={() => {}}
                  onSelectShot={() => {}}
                />
              </Monitor>
            </div>
            <div className={styles.vizStrip}>
              <div className={styles.vizLabel} data-tone={liveTone}>
                {liveTarget === "streamLive" ? "STREAM" : "LOCAL"}
              </div>
              <LevelMeter scope={liveTarget} />
              <MonitorAudioButton scope={liveTarget} />
            </div>
          </div>
        </div>
      </div>

      <LayerList
        layers={layers}
        editing={editing}
        selShot={selShot}
        onSelectShot={(layerId, shotId) => handleSelectShot(editing, layerId, shotId)}
        onPatchLayer={(id, p) => api?.updateLayer(editing, id, p)}
        onPatchShot={(layerId, shotId, p) => api?.updateShot(editing, layerId, shotId, p)}
        onAddLayer={addLayer}
        onAddShot={addShot}
        onDuplicateShot={(layerId, shotId) => api?.duplicateShot(editing, layerId, shotId)}
        onRemoveShot={(layerId, shotId) => {
          api?.removeShot(editing, layerId, shotId);
          if (selShot?.layerId === layerId && selShot?.shotId === shotId) setSelShot(null);
        }}
        onMoveShot={(srcLayerId, shotId, dstLayerId, toIndex) => {
          api?.moveShot(editing, srcLayerId, shotId, dstLayerId, toIndex);
          // keep the property panel pointed at the moved shot if it was selected
          setSelShot((s) =>
            s && s.shotId === shotId ? { ...s, layerId: dstLayerId } : s
          );
        }}
        onDropFiles={dropFilesToLayer}
        onRemoveLayer={(id) => {
          api?.removeLayer(editing, id);
          if (selShot?.layerId === id) setSelShot(null);
        }}
        onDuplicateLayer={(id) =>
          api?.duplicateLayer(editing, id).then((nid) => nid && setSelShot({ layerId: nid, shotId: null }))
        }
        onMoveLayer={(id, dir) => api?.moveLayer(editing, id, dir)}
      />

    </div>
  );
}
