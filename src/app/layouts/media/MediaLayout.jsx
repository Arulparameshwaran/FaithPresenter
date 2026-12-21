import { useEffect, useMemo, useRef, useState } from "react";
import { useMediaState, mediaApi } from "../../../shared/media";
import MediaStage from "../mediaout/MediaStage";
import LevelMeter from "./LevelMeter";
import * as bus from "./audioBus";
import { TransitionControls, LiveDock } from "./MonitorDock";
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
const MON_MIN_W = 200; // px — each monitor keeps at least this much width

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
 * the position to live. Patches always target the "preview" composition.
 */
function PreviewTransport({ state, selShot, onPatch }) {
  const layers = state?.preview?.layers || [];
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
          ? `Monitoring ${scope} — click to mute`
          : `Monitor ${scope} audio (switches monitoring away from the other scope)`
      }
    >
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 14v-2a9 9 0 0 1 18 0v2" />
        <path d="M21 14a4 4 0 0 1-4 4h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 14a4 4 0 0 0 4 4h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
      </svg>
    </button>
  );
}

function Monitor({ label, tone, onAir, editing, onSelect, footer, children }) {
  return (
    <div
      className={`${styles.monitor} ${styles[`monitor_${tone}`]} ${editing ? styles.monitorActive : ""}`}
      onClick={onSelect}
      title="Click to edit this composition"
    >
      <div className={styles.monitorLabel}>
        <span className={styles.monitorTag} data-tone={tone}>{label}</span>
        {onAir && <span className={styles.onAir}>ON AIR</span>}
      </div>
      <div className={styles.screen}>{children}</div>
      {footer}
    </div>
  );
}

export default function MediaLayout({ embedded = false }) {
  const state = useMediaState();
  const [editing, setEditing] = useState("preview"); // which composition the panels edit
  const [selShot, setSelShot] = useState(null); // { layerId, shotId }
  const [paneTab, setPaneTab] = useState("props"); // props | mixer | songs — left column tabs
  const api = mediaApi();

  const comp = state?.[editing];
  const layers = useMemo(() => comp?.layers || [], [comp?.layers]);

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

  const take = () => api?.take();

  // Songs → stage: sections become text shots (one shot per section) in
  // PREVIEW, so Take advances section-by-section like any other deck.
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
  const sendSongToPreview = async (song, section = null, dest = null) => {
    if (!api?.addShot) return;
    const previewLayers = state?.preview?.layers || [];
    let layerId = null;
    if (dest?.kind === "layer") {
      const layer = previewLayers.find((l) => l.id === dest.layerId);
      if (layer) {
        layerId = layer.id;
        if (dest.mode === "replaceText") {
          const removed = new Set();
          for (const s of layer.shots || []) {
            if (s.type === "text") {
              // removeShot is fire-and-forget; IPC ordering guarantees the
              // removals are processed before the addShot invokes below.
              api.removeShot("preview", layerId, s.id);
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
          "preview",
          dest.name || "Songs",
          dest.index ?? null
        );
        layerId = nid;
      } else {
        layerId = previewLayers.find(
          (l) => (l.name || "").toLowerCase() === "songs"
        )?.id;
        if (!layerId) {
          const { layerId: nid } = await api.addEmptyLayer("preview", "Songs");
          layerId = nid;
        }
      }
    }
    const targets = section ? [section] : song.sections || [];
    let lastShotId = null;
    for (const s of targets) {
      // No `title` — the song name must not render on screen; only the
      // lyrics. The shot covers the whole stage: text sits directly on the
      // panel with no box bounds, and "fill" auto-fit scales the lyrics to
      // the screen — dragging the (full-screen) box edges still resizes text.
      lastShotId = await api.addShot("preview", layerId, {
        type: "text",
        name: `${song.title} — ${s.label}`,
        text: s.lines.join("\n"),
        fontSize: 100,
        autoFit: "fill",
        align: "center",
        valign: "middle",
        geom: { x: 0, y: 0, w: 100, h: 100 },
      });
    }
    if (lastShotId) {
      api.selectShot("preview", layerId, lastShotId);
      setEditing("preview");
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

  // Shared shot-activation path for the deck, monitors and hotkeys.
  const handleSelectShot = (compName, layerId, shotId) => {
    api?.selectShot(compName, layerId, shotId);
    setSelShot({ layerId, shotId });
    if (compName === "preview" && autoLiveRef.current) api?.take();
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
    if (total <= MON_MIN_W * 2) return;
    const move = (ev) => {
      const w = Math.max(MON_MIN_W, Math.min(total - MON_MIN_W, ev.clientX - left));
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
            const shot = shotId ? layer?.shots?.find((s) => s.id === shotId) : null;
            const isMediaShot =
              shot &&
              (shot.type === "video" || shot.type === "audio") &&
              shot.media?.path;
            if (!isMediaShot) {
              api?.take();
              break;
            }
            if (editing === "live") {
              // Space while editing LIVE on a media shot = transport:
              // pause/resume playback (never takes — you're on live).
              api?.updateShot("live", layer.id, shot.id, {
                playback: { playing: !shot.playback?.playing },
              });
            } else {
              // Preview: Space always TAKES. Media shots resume playing
              // on live after the take; pausing live first would make the
              // first press look like it did nothing.
              api?.take();
              api?.updateShot("live", layer.id, shot.id, {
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
            if (editing === "preview" && autoLiveRef.current) api?.take();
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
                layers={state?.preview?.layers}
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
          <div className={styles.vizLabel} data-tone="preview">PREVIEW</div>
          <LevelMeter scope="preview" />
          <MonitorAudioButton scope="preview" />
        </div>

        <div
          ref={previewWrapRef}
          className={styles.monitorWrap}
          style={{ flexGrow: monRatio }}
        >
        <Monitor
          label="PREVIEW"
          tone="preview"
          editing={editing === "preview"}
          onSelect={() => setEditing("preview")}
          footer={
            <div className={styles.monitorBar} onClick={(e) => e.stopPropagation()}>
              <PreviewTransport
                state={state}
                selShot={selShot}
                onPatch={(layerId, shotId, p) =>
                  api?.updateShot("preview", layerId, shotId, p)
                }
              />
              <label
                className={styles.chk}
                title="AutoLive — selecting a shot in Preview takes the composition live immediately"
              >
                <input type="checkbox" checked={autoLive} onChange={toggleAutoLive} />
                AutoLive
              </label>
              <TransitionControls state={state} />
            </div>
          }
        >
          <MediaStage
            composition="preview"
            fit="fill"
            editable={editing === "preview"}
            selectedShot={editing === "preview" ? selShot : null}
            onPatchGeom={(id, geom, shotId) =>
              shotId
                ? api?.updateShot(editing, id, shotId, { geom })
                : api?.updateLayer(editing, id, geom)
            }
            onSelectShot={(layerId, shotId) => handleSelectShot("preview", layerId, shotId)}
          />
        </Monitor>
        </div>

        <div
          className={styles.monResize}
          onPointerDown={onMonResizeDown}
          title="Drag to resize preview / live"
        />

        <div
          ref={liveWrapRef}
          className={styles.monitorWrap}
          style={{ flexGrow: 1 - monRatio }}
        >
        <Monitor
          label="LIVE"
          tone="live"
          onAir={!!state?.programActive}
          editing={editing === "live"}
          onSelect={() => setEditing("live")}
          footer={<LiveDock onTake={take} hotkeys={hotkeys} />}
        >
          <MediaStage
            composition="live"
            fit="fill"
            editable={editing === "live"}
            selectedShot={editing === "live" ? selShot : null}
            onPatchGeom={(id, geom, shotId) =>
              shotId
                ? api?.updateShot(editing, id, shotId, { geom })
                : api?.updateLayer(editing, id, geom)
            }
            onSelectShot={(layerId, shotId) => handleSelectShot("live", layerId, shotId)}
          />
        </Monitor>
        </div>

        <div className={styles.vizStrip}>
          <div className={styles.vizLabel} data-tone="live">LIVE</div>
          <LevelMeter scope="live" />
          <MonitorAudioButton scope="live" />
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
