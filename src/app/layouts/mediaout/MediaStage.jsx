import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMediaState, flatLayer, isLiveComp, STAGE_W, STAGE_H } from "../../../shared/media";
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

const GEO_TYPES = new Set(["image", "video", "text", "camera", "crowd", "ppt"]);
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_CURSOR = {
  nw: "nwse-resize", se: "nwse-resize",
  ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize",
  e: "ew-resize", w: "ew-resize",
};

function LayerStack({ layers, comp }) {
  const raws = layers || [];
  const flats = raws.map(flatLayer);
  return (
    <>
      {raws.map((raw, i) => (
        <StageLayer
          key={raw.id}
          layer={flats[i]}
          layers={flats}
          raw={raw}
          comp={comp}
          zIndex={i}
        />
      ))}
    </>
  );
}

const ABS_FILL = { position: "absolute", inset: 0 };

/**
 * "Did this layer change across a take" signature — runtime playback
 * (playing/time/duration) is stripped so clock ticks don't count as edits.
 */
function layerSig(l) {
  return JSON.stringify({
    ...l,
    shots: (l.shots || []).map((s) => {
      const rest = { ...s };
      delete rest.playback;
      return rest;
    }),
  });
}

/**
 * Take transition scoped to the layers that actually changed: unchanged
 * layers stay mounted and never animate, a changed layer crossfades its old
 * version out under the new one in the same z slot, added layers animate in,
 * removed layers fade out. Each item is a full-stage wrapper carrying its
 * own zIndex, so global layer ordering is preserved.
 */
function SwapStack({ prev, next, cls, dur, nonce, compName }) {
  const flatsPrev = useMemo(() => (prev || []).map(flatLayer), [prev]);
  const flatsNext = useMemo(() => (next || []).map(flatLayer), [next]);
  const prevMap = useMemo(
    () => new Map((prev || []).map((l, i) => [l.id, { raw: l, flat: flatsPrev[i], z: i }])),
    [prev, flatsPrev]
  );
  const nextIds = useMemo(() => new Set((next || []).map((l) => l.id)), [next]);
  const durStyle = { "--tr-dur": `${dur}ms` };
  const hidden = (l) => l.visible === false || l.previewOff;
  const items = [];

  // Removed layers fade out at their previous stack position.
  (prev || []).forEach((raw, i) => {
    if (nextIds.has(raw.id) || hidden(raw)) return;
    items.push(
      <div
        key={`out-${nonce}-${raw.id}`}
        className="tr-fade-out"
        style={{ ...ABS_FILL, zIndex: i, ...durStyle }}
      >
        <StageLayer layer={flatsPrev[i]} layers={flatsPrev} raw={raw} comp={compName} />
      </div>
    );
  });

  (next || []).forEach((raw, i) => {
    const old = prevMap.get(raw.id);
    const changed = !old || layerSig(old.raw) !== layerSig(raw);
    // A layer that is hidden in the incoming comp leaves IMMEDIATELY — no
    // fade-out ghost lingering on air (matches the old whole-stack rule).
    if (hidden(raw)) return;
    if (!changed) {
      items.push(
        <div key={raw.id} style={{ ...ABS_FILL, zIndex: i }}>
          <StageLayer layer={flatsNext[i]} layers={flatsNext} raw={raw} comp={compName} />
        </div>
      );
      return;
    }
    if (!old) {
      // Added layer — animates in.
      items.push(
        <div
          key={`in-${nonce}-${raw.id}`}
          className={cls}
          style={{ ...ABS_FILL, zIndex: i, ...durStyle }}
        >
          <StageLayer layer={flatsNext[i]} layers={flatsNext} raw={raw} comp={compName} />
        </div>
      );
      return;
    }
    // Changed layer — old fades out under the new one, both in this z slot.
    items.push(
      <div key={raw.id} style={{ ...ABS_FILL, zIndex: i }}>
        <div
          key={`out-${nonce}-${raw.id}`}
          className="tr-fade-out"
          style={{ ...ABS_FILL, ...durStyle }}
        >
          <StageLayer layer={old.flat} layers={flatsPrev} raw={old.raw} comp={compName} />
        </div>
        <div
          key={`in-${nonce}-${raw.id}`}
          className={cls}
          style={{ ...ABS_FILL, ...durStyle }}
        >
          <StageLayer layer={flatsNext[i]} layers={flatsNext} raw={raw} comp={compName} />
        </div>
      </div>
    );
  });

  return <div className={styles.takeIn}>{items}</div>;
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
function EditOverlay({ layers, scale, onPatchGeom, onSelectShot, selectedShot }) {
  const stageRef = useRef(null);
  const drag = useRef(null);
  const pending = useRef(null);
  const raf = useRef(0);
  const [activeKey, setActiveKey] = useState(null);
  // Live geometry of the box being dragged — the outline follows the
  // pointer instead of freezing at the drag-start rect while rAF patches
  // move the actual content.
  const [dragGeom, setDragGeom] = useState(null);
  const patchRef = useRef(onPatchGeom);
  useEffect(() => {
    patchRef.current = onPatchGeom;
  }, [onPatchGeom]);

  // Bigger hit targets — handles only appear on the selected box, so they
  // can afford to be generous without cluttering the stage.
  const hs = clamp(20 / Math.max(scale, 0.15), 20, 48); // handle size in stage px
  const selLayerId = selectedShot?.layerId ?? null;
  const selShotId = selectedShot?.shotId ?? null;

  const flush = useCallback(() => {
    raf.current = 0;
    if (pending.current) {
      const p = pending.current;
      patchRef.current?.(p.layerId, p.geom, p.shotId);
      setDragGeom({ key: p.key, geom: p.geom });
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
      setDragGeom(null);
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
    if (l.visible === false || l.previewOff || l.locked) continue;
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
        const selected =
          it.key === `${selLayerId}:${selShotId}` ||
          it.shot?.id === selShotId ||
          (selShotId == null && it.layerId === selLayerId);
        const g = dragGeom?.key === it.key ? dragGeom.geom : it.orig;
        return (
          <div
            key={it.key}
            className={`${styles.editBox} ${active || selected ? styles.editBoxActive : ""}`}
            style={{
              left: `${g.x}%`,
              top: `${g.y}%`,
              width: `${g.w}%`,
              height: `${g.h}%`,
              cursor: "move",
            }}
            onPointerDown={(e) => startDrag(e, it, "move")}
            onClick={(e) => {
              e.stopPropagation();
              onSelectShot?.(it.layerId, it.shot?.id || it.shotId);
            }}
          >
            <span className={styles.editTag}>{it.name}</span>
            {(selected || active) && HANDLES.map((h) => {
              // Handles normally straddle the box edge — but when the box is
              // flush with the stage (e.g. full-screen text shots), the outer
              // half is clipped by the stage's overflow:hidden, leaving an
              // ungrabbable sliver. Pull those handles inside instead.
              const flushTop = g.y <= 1;
              const flushBottom = g.y + g.h >= 99;
              const flushLeft = g.x <= 1;
              const flushRight = g.x + g.w >= 99;
              return (
              <div
                key={h}
                className={styles.editHandle}
                style={{
                  width: hs,
                  height: hs,
                  cursor: HANDLE_CURSOR[h],
                  ...(h.includes("n") ? { top: flushTop ? hs / 2 : -hs / 2 } : {}),
                  ...(h.includes("s") ? { bottom: flushBottom ? hs / 2 : -hs / 2 } : {}),
                  ...(h.includes("w") ? { left: flushLeft ? hs / 2 : -hs / 2 } : {}),
                  ...(h.includes("e") ? { right: flushRight ? hs / 2 : -hs / 2 } : {}),
                }}
                onPointerDown={(e) => startDrag(e, it, h)}
              />
              );
            })}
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
  composition = "localLive",
  fit = "fit",
  editable = false,
  onPatchGeom,
  onSelectShot,
  selectedShot = null,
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

  // Take transition (live compositions only): diff the outgoing vs incoming
  // layer stacks and animate ONLY the layers that changed — unchanged
  // layers stay put instead of the whole screen fading/sliding at once.
  // Layout effect: the swap must be applied in the same commit as the new
  // layers, or the first frame paints the incoming stack un-animated.
  const [swap, setSwap] = useState(null); // { prev, cls, dur, n }
  const swapNonce = useRef(0);
  const prevSeq = useRef(null);
  const prevLayers = useRef(null);
  const fadeTimer = useRef(null);

  useLayoutEffect(() => {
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
    const type = isLiveComp(composition) ? state?.transition?.type : "cut";
    const cls = TRANSITION_CLASS[type];
    const dur = state?.transition?.durationMs ?? 600;
    const incoming = comp?.layers || [];
    // Skip the transition entirely when nothing visible changed.
    const oldById = new Map((old || []).map((l) => [l.id, l]));
    const nextIds = new Set(incoming.map((l) => l.id));
    const anyChange =
      incoming.some((l) => {
        const o = oldById.get(l.id);
        return !o || layerSig(o) !== layerSig(l);
      }) || (old || []).some((l) => !nextIds.has(l.id));
    if (cls && anyChange) {
      setSwap({ prev: old || [], cls, dur, n: ++swapNonce.current });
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
        {swap ? (
          <SwapStack
            prev={swap.prev}
            next={comp?.layers || []}
            cls={swap.cls}
            dur={swap.dur}
            nonce={swap.n}
            compName={composition}
          />
        ) : (
          <div className={styles.takeIn}>
            <LayerStack layers={comp?.layers} comp={composition} />
          </div>
        )}
        {editable && (
          <EditOverlay
            layers={comp?.layers || []}
            scale={scale}
            onPatchGeom={onPatchGeom}
            onSelectShot={onSelectShot}
            selectedShot={selectedShot}
          />
        )}
      </div>
    </div>
  );
}
