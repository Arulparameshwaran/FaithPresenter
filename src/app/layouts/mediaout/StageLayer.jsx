import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { mediaUrl } from "../../../shared/media";
import { parseLrc, cueIndexAt, outlineShadow, textFontStack } from "./textUtils";
import { useMediaSync } from "./useMediaSync";
import { lookStyle, layerBox } from "./lookUtils";
import KeyedMedia from "./KeyedMedia";
import CrowdLayer from "./CrowdLayer";
import PptLayer from "./PptLayer";
import styles from "./MediaStage.module.css";

const GEOMETRY_TYPES = new Set(["image", "video", "text", "camera", "crowd", "ppt"]);

function MediaVisual({ layer }) {
  const ref = useRef(null);
  useMediaSync(ref, layer);
  const src = mediaUrl(layer.media?.path);
  const fit = layer.fit === "contain" ? "contain" : layer.fit === "stretch" ? "stretch" : "cover";
  const look = lookStyle(layer);
  // WebGL path mounts only for shader effects CSS can't do (chroma key,
  // sharpen); everything else stays on the free CSS filter/transform path.
  const gpu = !!layer.chromaKey?.enabled || (layer.sharpen ?? 0) > 0;

  if (layer.type === "image") {
    if (!src) return <div className={styles.placeholder}>{layer.name || "Image"}</div>;
    if (gpu) {
      return (
        <KeyedMedia
          layer={layer}
          src={src}
          kind="image"
          fit={fit}
          style={look}
          className={styles.media}
        />
      );
    }
    return (
      <img
        className={styles.media}
        src={src}
        alt=""
        draggable={false}
        style={{ objectFit: fit === "stretch" ? "fill" : fit, ...look }}
      />
    );
  }

  // video
  if (!src) return <div className={styles.placeholder}>{layer.name || "Video"}</div>;
  if (gpu) {
    return (
      <KeyedMedia
        layer={layer}
        src={src}
        kind="video"
        fit={fit}
        style={look}
        className={styles.media}
      />
    );
  }
  return (
    <video
      ref={ref}
      className={styles.media}
      src={src}
      style={{ objectFit: fit === "stretch" ? "fill" : fit, ...look }}
      muted
      playsInline
      preload="auto"
      draggable={false}
    />
  );
}

function TextLayer({ layer, layers }) {
  const cues = useMemo(
    () => (layer.mode === "lrc" ? parseLrc(layer.lrc) : []),
    [layer.mode, layer.lrc]
  );
  const boxRef = useRef(null);
  const textRef = useRef(null);
  // Bumped when web fonts finish loading — Tamil/Indic glyphs have different
  // metrics than the fallback font, so the first auto-fit measurement can be
  // wrong and must be recomputed once the real font swaps in.
  const [fontRev, setFontRev] = useState(0);

  // Clock: explicit choice, else first playing A/V layer in the composition
  const clockLayer =
    (layer.clockLayerId && layers.find((l) => l.id === layer.clockLayerId)) ||
    layers.find((l) => ["audio", "video"].includes(l.type) && l.playback?.playing);
  const clockTime = clockLayer?.playback?.time || 0;

  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    const bump = () => setFontRev((r) => r + 1);
    fonts.ready.then(bump).catch(() => {});
    fonts.addEventListener?.("loadingdone", bump);
    return () => fonts.removeEventListener?.("loadingdone", bump);
  }, []);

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

  // Auto-fit: measure the rendered text block against the layer box and
  // write a scaled fontSize straight to the DOM. Runs synchronously in a
  // layout effect (before paint) with no React state, so there is no
  // render/measure loop to bounce.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const base = layer.fontSize || 64;
    if (!layer.autoFit) {
      box.style.fontSize = `${base}px`;
      return;
    }
    // Content-box size: clientHeight includes padding, and boxBg padding
    // ("2% 3%") resolves against the box WIDTH — measure it, don't guess.
    const cs = window.getComputedStyle(box);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const avail = box.clientHeight - padY;
    const availW = box.clientWidth - padX;
    // "fill" scales BOTH ways so the box size directly drives text size;
    // plain `true` only ever shrinks below the chosen fontSize.
    const fill = layer.autoFit === "fill";
    // Fill mode targets ~95% of the box so outlines/shadows don't kiss
    // the edges; shrink mode keeps the full box as its limit.
    const fitAvail = fill ? avail * 0.95 : avail;
    // Floor is deliberately tiny: clipping is worse than small text — the
    // user can always enlarge the box or pick a smaller fontSize.
    const MIN_SCALE = 0.05;
    if (!fitAvail || fitAvail <= 0) {
      box.style.fontSize = `${base * MIN_SCALE}px`;
      return;
    }
    // Height is NOT linear in font size once text wraps (halving the font
    // can quarter the height), so a ratio-based loop oscillates forever
    // between two sizes. Binary-search the largest scale that still fits.
    const fits = (scale) => {
      box.style.fontSize = `${base * scale}px`;
      const el = textRef.current;
      if (!el) return false;
      if (el.scrollHeight > fitAvail + 0.5) return false;
      if (!wrap && availW > 0 && el.scrollWidth > availW + 0.5) return false;
      return true;
    };
    let lo = MIN_SCALE;
    let hi = fill ? 8 : 1;
    if (!fits(lo)) {
      box.style.fontSize = `${base * lo}px`;
      return;
    }
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    // Fill mode converges to the box-fitting size regardless of fontSize —
    // so the Size slider acts as a multiplier of that fit (100 = exactly
    // fill, 150 = 1.5x, 50 = half). Other modes use the fitted size directly.
    const fitted = base * lo;
    let finalPx = fill
      ? fitted * Math.min(2, Math.max(0.2, (layer.fontSize || 100) / 100))
      : fitted;
    if (fill && finalPx > 0) {
      const el = textRef.current;
      // Fill mode scales ANY content to ~95% of the box height, so a
      // one-line lyric becomes screen-filling. Cap the block height by
      // visual line count instead: short lyrics stay centered and modest,
      // longer ones ramp up toward the full-height fill. Re-measure after
      // each shrink — smaller fonts wrap less, which can drop the count.
      const LINE_CAP = { 1: 0.3, 2: 0.42, 3: 0.58, 4: 0.75 };
      for (let iter = 0; iter < 3 && el; iter++) {
        box.style.fontSize = `${finalPx}px`;
        const lhPx =
          parseFloat(window.getComputedStyle(box).lineHeight) || finalPx * 1.3;
        const blockH = el.scrollHeight;
        const visualLines = Math.round(blockH / Math.max(1, lhPx));
        const cap = LINE_CAP[visualLines];
        if (!cap || blockH <= 0) break;
        const targetH = avail * cap;
        if (blockH <= targetH) break;
        const next = finalPx * (targetH / blockH);
        if (Math.abs(next - finalPx) < 0.5) break;
        finalPx = next;
      }
      // Readability floor: never let fill mode render below ~30px on a
      // full-size stage — but only when the larger size still fits, so
      // nothing starts clipping.
      const FLOOR_PX = 30;
      if (finalPx < FLOOR_PX && avail >= 300) {
        box.style.fontSize = `${FLOOR_PX}px`;
        if (el && el.scrollHeight <= fitAvail + 2) finalPx = FLOOR_PX;
      }
    }
    box.style.fontSize = `${finalPx}px`;
  }, [
    layer.autoFit, layer.boxBg, layer.text, layer.lrc, layer.title, layer.mode,
    layer.fontSize, layer.fontFamily, layer.fontWeight, layer.lineHeight,
    layer.letterSpacing, layer.wrap, layer.bold, layer.align, layer.valign,
    layer.w, layer.h, layer.geom, clockTime, fontRev, wrap,
  ]);

  const fontSize = layer.fontSize || 64;

  const boxStyle = {
    // StageLayer's wrapper already positions the shot (geometry + opacity),
    // so the text box just fills it. Re-applying layerBox() here nested the
    // geometry inside itself: a 50% box became 25% and clipped text early.
    position: "absolute",
    inset: 0,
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
    padding: layer.boxBg ? "2% 4%" : "4% 4%",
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

const CAM_RES = {
  "1080p": { width: 1920, height: 1080 },
  "720p": { width: 1280, height: 720 },
  "480p": { width: 854, height: 480 },
};
const CAM_FPS = { 24: 24, 30: 30, 60: 60 };

function CameraLayer({ layer }) {
  const ref = useRef(null);
  const [stream, setStream] = useState(null);
  const [error, setError] = useState("");

  const res = CAM_RES[layer.resolution];
  const fps = CAM_FPS[layer.frameRate];

  useEffect(() => {
    let dead = false;
    let s = null;
    const fail = () => {
      if (!dead) setError("Camera unavailable — check device/permission");
    };
    if (!navigator.mediaDevices?.getUserMedia) {
      queueMicrotask(fail);
      return () => {
        dead = true;
      };
    }
    const constraints = {
      video: {
        deviceId: layer.deviceId ? { exact: layer.deviceId } : undefined,
        facingMode: layer.facingMode || "user",
        ...(res
          ? { width: { ideal: res.width }, height: { ideal: res.height } }
          : { width: { ideal: 1280 }, height: { ideal: 720 } }),
        ...(fps ? { frameRate: { ideal: fps } } : {}),
      },
      audio: false,
    };
    navigator.mediaDevices
      .getUserMedia(constraints)
      .then((st) => {
        if (dead) {
          st.getTracks().forEach((t) => t.stop());
          return;
        }
        s = st;
        // If the device dies mid-show, surface the fallback message.
        st.getVideoTracks()[0]?.addEventListener("ended", fail);
        setError("");
        setStream(st);
      })
      .catch(fail);
    return () => {
      dead = true;
      s?.getTracks().forEach((t) => t.stop());
      setStream(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer.deviceId, layer.facingMode, layer.resolution, layer.frameRate]);

  // Plain (non-keyed) path: attach the stream to the visible element.
  useEffect(() => {
    const el = ref.current;
    if (el && stream) {
      el.srcObject = stream;
      el.play().catch(() => {});
    }
  }, [stream]);

  // Self-view mirror composes with the shot's flipH via XOR — mirror flips
  // horizontally, so flipH+mirror cancel out rather than double-flipping.
  const lookLayer = layer.mirror
    ? { ...layer, flipH: !layer.flipH }
    : layer;
  const look = lookStyle(lookLayer);
  const gpu = !!layer.chromaKey?.enabled || (layer.sharpen ?? 0) > 0;
  if (error && !stream) {
    return <div className={styles.placeholder}>{error}</div>;
  }
  if (gpu) {
    if (!stream) return <div className={styles.placeholder}>{layer.name || "Camera"}</div>;
    return (
      <KeyedMedia
        layer={lookLayer}
        stream={stream}
        kind="camera"
        fit={layer.fit === "contain" ? "contain" : "cover"}
        style={look}
        className={styles.media}
      />
    );
  }

  return (
    <video
      ref={ref}
      className={styles.media}
      style={{
        objectFit: layer.fit === "contain" ? "contain" : "cover",
        ...look,
      }}
      autoPlay
      playsInline
      muted
    />
  );
}

export default function StageLayer({ layer, layers, raw, comp, zIndex }) {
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
      case "crowd":
        return <CrowdLayer layer={layer} layers={layers} comp={comp} />;
      case "ppt":
        return <PptLayer layer={layer} />;
      default:
        return null;
    }
  })();

  if (!inner) return null;

  // Effective opacity = track opacity × active-shot opacity (media shots only
  // expose the shot slider; text uses glyph-level textOpacity instead).
  const shot =
    raw?.shots?.find((s) => s.id === raw.activeShot) || raw?.shots?.[0] || null;
  const boxOpacity = raw
    ? (raw.opacity ?? 1) * (shot?.type !== "text" ? shot?.opacity ?? 1 : 1)
    : layer.opacity ?? 1;

  const vignette =
    layer.type !== "text" && (layer.vignette ?? 0) > 0 ? (
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background: `radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,${((layer.vignette ?? 0) * 0.9).toFixed(2)}) 100%)`,
        }}
      />
    ) : null;

  return (
    <div style={{ ...layerBox(layer, boxOpacity), zIndex }}>
      {inner}
      {vignette}
    </div>
  );
}
