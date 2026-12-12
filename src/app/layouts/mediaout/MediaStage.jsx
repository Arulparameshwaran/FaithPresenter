import { useCallback, useEffect, useRef, useState } from "react";
import { useMediaState, flatLayer, STAGE_W, STAGE_H } from "../../../shared/media";
import StageLayer from "./StageLayer";
import "../transitions.css";
import styles from "./MediaStage.module.css";

const TRANSITION_CLASS = {
  fade: "tr-fade-in",
  "slide-left": "tr-slide-left-in",
  "slide-right": "tr-slide-right-in",
  "slide-up": "tr-slide-up-in",
  "slide-down": "tr-slide-down-in",
  "wipe-left": "tr-wipe-left-in",
  "wipe-right": "tr-wipe-right-in",
  "wipe-up": "tr-wipe-up-in",
  "wipe-down": "tr-wipe-down-in",
};

const GEO_TYPES = new Set(["image", "video", "text", "camera"]);
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_CURSOR = {
  nw: "nwse-resize", se: "nwse-resize",
  ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize",
  e: "ew-resize", w: "ew-resize",
};

function LayerStack({ layers }) {
  const flats = (layers || []).map(flatLayer);
  return (
    <>
      {flats.map((l) => (
        <StageLayer key={l.id} layer={l} layers={flats} />
      ))}
    </>
  );
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

function computeGeom(d) {
  const o = d.orig;
  let l = o.x, t = o.y, r = o.x + o.w, b = o.y + o.h;
  const dx = d.dx, dy = d.dy;
  if (d.mode === "move") {
    l += dx; t += dy; r += dx; b += dy;
  } else {
    if (d.mode.includes("w")) l += dx;
    if (d.mode.includes("e")) r += dx;
    if (d.mode.includes("n")) t += dy;
    if (d.mode.includes("s")) b += dy;
  }
  l = clamp(l, 0, 98);
  t = clamp(t, 0, 98);
  r = clamp(r, l + 2, 100);
  b = clamp(b, t + 2, 100);
  return { x: +l.toFixed(2), y: +t.toFixed(2), w: +(r - l).toFixed(2), h: +(b - t).toFixed(2) };
}

/**
 * Interactive geometry overlay for the monitor being edited: drag a layer box
 * to move it, drag a handle to resize. Geometry is % of the stage; deltas are
 * computed from the stage's on-screen rect so they stay correct at any scale.
 * Patches are throttled to one IPC send per animation frame.
 *
 * Each editable item resolves the layer's ACTIVE shot: shots may be mixed
 * types. Dragging/resizing always writes the SHOT's own `geom` (seeded from
 * the effective box), so every shot can be realigned independently of the
 * layer track and of sibling shots. onPatchGeom(layerId, geom, shotId) —
 * shotId set means patch shot.geom, otherwise patch the layer's x/y/w/h.
 */
function EditOverlay({ layers, scale, onPatchGeom, onSelectShot }) {
  const stageRef = useRef(null);
  const drag = useRef(null);
  const pending = useRef(null);
  const raf = useRef(0);
  const [activeKey, setActiveKey] = useState(null);
  const patchRef = useRef(onPatchGeom);
  useEffect(() => {
    patchRef.current = onPatchGeom;
  }, [onPatchGeom]);

  const hs = clamp(14 / Math.max(scale, 0.15), 14, 40); // handle size in stage px

  const flush = useCallback(() => {
    raf.current = 0;
    if (pending.current) {
      const p = pending.current;
      patchRef.current?.(p.layerId, p.geom, p.shotId);
      pending.current = null;
    }
  }, []);

  const onMove = useCallback(
    (e) => {
      const d = drag.current;
      if (!d) return;
      const rect = d.rect;
      const dx = ((e.clientX - d.sx) / rect.width) * 100;
      const dy = ((e.clientY - d.sy) / rect.height) * 100;
      pending.current = { ...d.target, geom: computeGeom({ ...d, dx, dy }) };
      if (!raf.current) raf.current = requestAnimationFrame(flush);
    },
    [flush]
  );

  const onUp = useCallback(
    (e) => {
      const d = drag.current;
      if (!d) return;
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      const rect = d.rect;
      const dx = ((e.clientX - d.sx) / rect.width) * 100;
      const dy = ((e.clientY - d.sy) / rect.height) * 100;
      patchRef.current?.(d.target.layerId, computeGeom({ ...d, dx, dy }), d.target.shotId);
      pending.current = null;
      drag.current = null;
      setActiveKey(null);
    },
    [onMove]
  );

  useEffect(
    () => () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf.current);
    },
    [onMove]
  );

  const startDrag = (e, item, mode) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    drag.current = {
      mode,
      sx: e.clientX,
      sy: e.clientY,
      rect,
      target: item,
      orig: item.orig,
    };
    setActiveKey(item.key);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  // Resolve editable items: visible layers whose ACTIVE shot is a geometry type.
  const items = [];
  for (const l of layers) {
    if (l.visible === false || l.previewOff) continue;
    const shot = l.shots?.find((s) => s.id === l.activeShot) || l.shots?.[0];
    const type = shot?.type || l.type;
    if (!GEO_TYPES.has(type)) continue;
    const g = shot?.geom || l;
    items.push({
      key: `${l.id}:${shot?.id || ""}`,
      layerId: l.id,
      shotId: shot?.id || null,
      shot,
      name: l.name || type,
      orig: {
        x: g.x ?? 0,
        y: g.y ?? 0,
        w: g.w ?? 100,
        h: g.h ?? 100,
      },
    });
  }

  return (
    <div ref={stageRef} className={styles.editOverlay}>
      {items.map((it) => {
        const active = it.key === activeKey;
        const o = it.orig;
        return (
          <div
            key={it.key}
            className={`${styles.editBox} ${active ? styles.editBoxActive : ""}`}
            style={{
              left: `${o.x}%`,
              top: `${o.y}%`,
              width: `${o.w}%`,
              height: `${o.h}%`,
              cursor: "move",
            }}
            onPointerDown={(e) => startDrag(e, it, "move")}
            onClick={(e) => {
              e.stopPropagation();
              onSelectShot?.(it.layerId, it.shot?.id || it.shotId);
            }}
          >
            <span className={styles.editTag}>{it.name}</span>
            {HANDLES.map((h) => (
              <div
                key={h}
                className={styles.editHandle}
                style={{
                  width: hs,
                  height: hs,
                  cursor: HANDLE_CURSOR[h],
                  ...(h.includes("n") ? { top: -hs / 2 } : {}),
                  ...(h.includes("s") ? { bottom: -hs / 2 } : {}),
                  ...(h.includes("w") ? { left: -hs / 2 } : {}),
                  ...(h.includes("e") ? { right: -hs / 2 } : {}),
                }}
                onPointerDown={(e) => startDrag(e, it, h)}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Renders one media composition (preview or live) scaled to fit its window.
 * All slaves: media elements are muted and drift-correct toward the shared
 * playback clock owned by the control window's media engine.
 * fit: "fit" keeps 16:9 letterboxed; "fill" stretches to the panel exactly.
 * editable: show drag/resize handles (control window only).
 */
export default function MediaStage({
  composition = "live",
  fit = "fit",
  editable = false,
  onPatchGeom,
  onSelectShot,
}) {
  const state = useMediaState();
  const comp = state?.[composition];
  const wrapRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setBox({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const sx = box.w > 0 ? box.w / STAGE_W : 1;
  const sy = box.h > 0 ? box.h / STAGE_H : 1;
  const scale = fit === "fill" ? 1 : Math.min(sx, sy);
  const transform =
    fit === "fill"
      ? `translate(-50%, -50%) scale(${sx}, ${sy})`
      : `translate(-50%, -50%) scale(${scale})`;

  // Animated transition on Take / Clear (live composition only). The new
  // layer stack animates in over the outgoing stack, which stays mounted
  // until the transition completes.
  const [swap, setSwap] = useState(null); // { layers, cls, dur }
  const prevSeq = useRef(null);
  const prevLayers = useRef(null);
  const fadeTimer = useRef(null);

  useEffect(() => {
    const seq = comp?.takeSeq ?? 0;
    if (prevSeq.current === null) {
      prevSeq.current = seq;
      prevLayers.current = comp?.layers;
      return;
    }
    if (prevSeq.current === seq) {
      prevLayers.current = comp?.layers;
      return;
    }
    prevSeq.current = seq;
    const old = prevLayers.current;
    prevLayers.current = comp?.layers;
    clearTimeout(fadeTimer.current);
    const type = composition === "live" ? state?.transition?.type : "cut";
    const cls = TRANSITION_CLASS[type];
    const dur = state?.transition?.durationMs ?? 600;
    if (cls && old && old.length > 0) {
      setSwap({ layers: old, cls, dur });
      fadeTimer.current = setTimeout(() => setSwap(null), dur + 80);
    } else {
      setSwap(null);
    }
    return () => clearTimeout(fadeTimer.current);
  }, [comp?.takeSeq, comp?.layers, composition, state?.transition]);

  return (
    <div ref={wrapRef} className={styles.wrap}>
      <div
        className={styles.stage}
        style={{
          width: STAGE_W,
          height: STAGE_H,
          transform,
        }}
      >
        {swap && <LayerStack layers={swap.layers} />}
        <div
          className={`${styles.takeIn} ${swap ? swap.cls : ""}`}
          style={swap ? { "--tr-dur": `${swap.dur}ms` } : undefined}
        >
          <LayerStack layers={comp?.layers} />
        </div>
        {editable && (
          <EditOverlay
            layers={comp?.layers || []}
            scale={scale}
            onPatchGeom={onPatchGeom}
            onSelectShot={onSelectShot}
          />
        )}
      </div>
    </div>
  );
}
