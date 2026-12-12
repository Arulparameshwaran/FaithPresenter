import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { mediaUrl } from "../../../shared/media";
import { parseLrc, cueIndexAt, outlineShadow, textFontStack } from "./textUtils";
import { useMediaSync } from "./useMediaSync";
import styles from "./MediaStage.module.css";

const GEOMETRY_TYPES = new Set(["image", "video", "text", "camera"]);

/**
 * Per-shot color grade (OBS "Color Correction"-style) → CSS filter string.
 * Only non-default values are emitted so untouched shots render identically.
 */
function lookFilter(layer) {
  const f = [];
  const b = layer.brightness ?? 1;
  const c = layer.contrast ?? 1;
  const s = layer.saturate ?? 1;
  const h = layer.hue ?? 0;
  const g = layer.grayscale ?? 0;
  const sep = layer.sepia ?? 0;
  const inv = layer.invert ?? 0;
  if (b !== 1) f.push(`brightness(${b})`);
  if (c !== 1) f.push(`contrast(${c})`);
  if (s !== 1) f.push(`saturate(${s})`);
  if (h) f.push(`hue-rotate(${h}deg)`);
  if (g > 0) f.push(`grayscale(${g})`);
  if (sep > 0) f.push(`sepia(${sep})`);
  if (inv > 0) f.push(`invert(${inv})`);
  return f.length ? f.join(" ") : undefined;
}

/** Per-shot crop (Wirecast-style L/R/T/B %) → clip-path inset of the shot box. */
function lookClip(layer) {
  const t = layer.cropTop ?? 0;
  const r = layer.cropRight ?? 0;
  const b = layer.cropBottom ?? 0;
  const l = layer.cropLeft ?? 0;
  if (!(t || r || b || l)) return undefined;
  return `inset(${t}% ${r}% ${b}% ${l}%)`;
}

/** Shared style for graded media visuals (image/video/camera). */
function lookStyle(layer) {
  return {
    filter: lookFilter(layer),
    clipPath: lookClip(layer),
    background: layer.bgColor || undefined,
  };
}

function layerBox(layer) {
  // A shot may carry its own `geom` override; otherwise the layer track's
  // x/y/w/h applies (flatLayer merges shot fields over layer meta).
  const g = layer.geom || layer;
  return {
    position: "absolute",
    left: `${g.x ?? layer.x ?? 0}%`,
    top: `${g.y ?? layer.y ?? 0}%`,
    width: `${g.w ?? layer.w ?? 100}%`,
    height: `${g.h ?? layer.h ?? 100}%`,
    opacity: layer.opacity ?? 1,
    overflow: "hidden",
  };
}

function MediaVisual({ layer }) {
  const ref = useRef(null);
  useMediaSync(ref, layer.playback);
  const src = mediaUrl(layer.media?.path);
  const fit = layer.fit === "contain" ? "contain" : layer.fit === "stretch" ? "fill" : "cover";
  const look = lookStyle(layer);

  if (layer.type === "image") {
    return src ? (
      <img className={styles.media} src={src} alt="" draggable={false} style={{ objectFit: fit, ...look }} />
    ) : (
      <div className={styles.placeholder}>{layer.name || "Image"}</div>
    );
  }

  // video
  return src ? (
    <video
      ref={ref}
      className={styles.media}
      src={src}
      style={{ objectFit: fit, ...look }}
      muted
      playsInline
      preload="auto"
      draggable={false}
    />
  ) : (
    <div className={styles.placeholder}>{layer.name || "Video"}</div>
  );
}

function TextLayer({ layer, layers }) {
  const cues = useMemo(
    () => (layer.mode === "lrc" ? parseLrc(layer.lrc) : []),
    [layer.mode, layer.lrc]
  );
  const boxRef = useRef(null);
  const textRef = useRef(null);

  // Clock: explicit choice, else first playing A/V layer in the composition
  const clockLayer =
    (layer.clockLayerId && layers.find((l) => l.id === layer.clockLayerId)) ||
    layers.find((l) => ["audio", "video"].includes(l.type) && l.playback?.playing);
  const clockTime = clockLayer?.playback?.time || 0;

  const shadows = [];
  if (layer.outline) {
    shadows.push(outlineShadow(layer.outlineSize || 2, layer.outlineColor || "rgba(0,0,0,0.92)"));
  }
  if (layer.shadow) {
    shadows.push(
      `0 ${layer.shadowOffset ?? 4}px ${layer.shadowBlur ?? 18}px rgba(0,0,0,0.65)`
    );
  }

  const justify =
    layer.valign === "top" ? "flex-start" : layer.valign === "bottom" ? "flex-end" : "center";
  const textOpacity = layer.textOpacity ?? 1;
  const dimOpacity = layer.lrcDimOpacity ?? 0.45;
  const wrap = layer.wrap !== false;

  // Auto-fit: iteratively measure the rendered text block against the layer
  // box and write a scaled fontSize straight to the DOM. Runs synchronously in
  // a layout effect (before paint) with no React state, so there is no
  // render/measure loop to bounce; each pass re-measures so line wrapping is
  // accounted for. needAtBase = scrollHeight / scale (height at scale 1).
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const base = layer.fontSize || 64;
    let scale = 1;
    if (layer.autoFit) {
      const avail = box.clientHeight - (layer.boxBg ? box.clientHeight * 0.04 : 0);
      for (let i = 0; i < 8; i++) {
        box.style.fontSize = `${base * scale}px`;
        const h = textRef.current?.scrollHeight || 0;
        if (!avail || !h) break;
        const need = h / scale;
        const target = Math.max(0.3, Math.min(1, avail / need));
        if (Math.abs(target - scale) < 0.02) {
          scale = target;
          break;
        }
        scale = target;
      }
    }
    box.style.fontSize = `${base * scale}px`;
  }, [
    layer.autoFit, layer.boxBg, layer.text, layer.lrc, layer.title, layer.mode,
    layer.fontSize, layer.fontFamily, layer.fontWeight, layer.lineHeight,
    layer.letterSpacing, layer.wrap, layer.bold, layer.align, layer.valign,
    layer.w, layer.h, layer.geom, clockTime,
  ]);

  const fontSize = layer.fontSize || 64;

  const boxStyle = {
    ...layerBox(layer),
    display: "flex",
    flexDirection: "column",
    alignItems: layer.align === "left" ? "flex-start" : layer.align === "right" ? "flex-end" : "center",
    justifyContent: justify,
    textAlign: layer.align || "center",
    fontFamily: textFontStack(layer.fontFamily),
    fontSize,
    fontWeight: layer.bold ? 700 : 400,
    fontStyle: layer.italic ? "italic" : "normal",
    color: layer.color || "#fff",
    lineHeight: layer.lineHeight || 1.3,
    letterSpacing: `${layer.letterSpacing || 0}px`,
    whiteSpace: wrap ? "normal" : "nowrap",
    overflowWrap: wrap ? "break-word" : "normal",
    textShadow: shadows.length ? shadows.join(", ") : undefined,
    background: layer.boxBg ? layer.boxColor || "rgba(0,0,0,0.55)" : undefined,
    borderRadius: layer.boxBg ? 14 : undefined,
    padding: layer.boxBg ? "2% 3%" : undefined,
    boxSizing: "border-box",
  };
  const glyphs = { opacity: textOpacity, width: "100%" };

  // Ticker: single line scrolling left across the box, looped.
  if (layer.mode === "scroll") {
    const msg = (layer.text || layer.title || "")
      .replace(/\s*\n\s*/g, "   •   ")
      .trim();
    const charW = (fontSize * 0.55);
    const dur = Math.max(4, (msg.length * charW) / (layer.scrollSpeed || 160));
    return (
      <div ref={boxRef} style={{ ...boxStyle, overflow: "hidden" }}>
        <div ref={textRef} style={glyphs}>
          {msg ? (
            <div className={styles.tickerTrack} style={{ animationDuration: `${dur}s` }}>
              <span>{msg}</span>
              <span aria-hidden="true">{msg}</span>
            </div>
          ) : (
            <span className={styles.dim}>No text</span>
          )}
        </div>
      </div>
    );
  }

  if (layer.mode === "lrc") {
    if (cues.length === 0) {
      return <div style={boxStyle} className={styles.dim}>{layer.lrc ? "Invalid LRC" : "No lyrics"}</div>;
    }
    const idx = cueIndexAt(cues, clockTime);
    const rows = [];
    if (idx > 0) rows.push({ cue: cues[idx - 1], dim: true });
    if (idx >= 0) rows.push({ cue: cues[idx], dim: false });
    else rows.push({ cue: cues[0], dim: true }); // before first cue: show upcoming
    if (idx >= 0 && idx + 1 < cues.length) rows.push({ cue: cues[idx + 1], dim: true });
    return (
      <div ref={boxRef} style={boxStyle}>
        <div ref={textRef} style={glyphs}>
          {layer.title ? (
            <div className={styles.lrcTitle} style={layer.titleColor ? { color: layer.titleColor } : undefined}>
              {layer.title}
            </div>
          ) : null}
          {rows.map((r, i) => (
            <div
              key={i}
              style={{
                opacity: r.dim ? dimOpacity * textOpacity : textOpacity,
                fontSize: r.dim ? "0.8em" : undefined,
              }}
            >
              {r.cue.text || "♪"}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const lines = (layer.text || "").split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0 && !layer.title) return null;
  return (
    <div ref={boxRef} style={boxStyle}>
      <div ref={textRef} style={glyphs}>
        {layer.title ? (
          <div className={styles.textTitle} style={layer.titleColor ? { color: layer.titleColor } : undefined}>
            {layer.title}
          </div>
        ) : null}
        {lines.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </div>
    </div>
  );
}

function CameraLayer({ layer }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !navigator.mediaDevices?.getUserMedia) return;
    let stream = null;
    let dead = false;
    const constraints = {
      video: {
        deviceId: layer.deviceId ? { exact: layer.deviceId } : undefined,
        facingMode: layer.facingMode || "user",
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    };
    navigator.mediaDevices
      .getUserMedia(constraints)
      .then((s) => {
        if (dead) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        el.srcObject = s;
        el.play().catch(() => {});
      })
      .catch(() => {});
    return () => {
      dead = true;
      stream?.getTracks().forEach((t) => t.stop());
      if (el) el.srcObject = null;
    };
  }, [layer.deviceId, layer.facingMode]);

  return (
    <video
      ref={ref}
      className={styles.media}
      style={{
        objectFit: layer.fit === "contain" ? "contain" : "cover",
        ...lookStyle(layer),
      }}
      autoPlay
      playsInline
      muted
    />
  );
}

export default function StageLayer({ layer, layers }) {
  if (!layer || layer.visible === false || layer.previewOff) return null;
  if (!GEOMETRY_TYPES.has(layer.type)) return null; // audio/mic have no picture

  const inner = (() => {
    switch (layer.type) {
      case "image":
      case "video":
        return <MediaVisual layer={layer} />;
      case "text":
        return <TextLayer layer={layer} layers={layers} />;
      case "camera":
        return <CameraLayer layer={layer} />;
      default:
        return null;
    }
  })();

  if (!inner) return null;
  return <div style={layerBox(layer)}>{inner}</div>;
}
