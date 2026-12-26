import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mediaUrl, mediaApi, COMP_LABELS } from "../../../shared/media";
import { outlineShadow } from "../mediaout/textUtils";
import { AUDIO_TYPES } from "./shotConsts";
import styles from "./MediaLayout.module.css";

const GEO_SHOT_TYPES = new Set(["image", "video", "text", "camera", "crowd", "ppt"]);

// Wirecast-style grouped "+ Shot" menu.
const SHOT_GROUPS = [
  ["Capture", [
    ["camera", "Camera"],
    ["mic", "Microphone"],
  ]],
  ["Media", [
    ["image", "Image"],
    ["video", "Video"],
    ["audio", "Audio"],
    ["ppt", "PowerPoint"],
  ]],
  ["Graphics", [
    ["text", "Text"],
    ["crowd", "Crowd (clap)"],
  ]],
];
// OS file drops onto a layer: extension → shot type (mirrors the filters
// in electron/services/mediaFiles.js, plus .pptx/.pptm decks).
const DROP_EXT_TYPES = {};
for (const [type, exts] of Object.entries({
  image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"],
  video: ["mp4", "m4v", "webm", "mov", "mkv", "avi"],
  audio: ["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus"],
  ppt: ["pptx", "pptm"],
})) {
  for (const ext of exts) DROP_EXT_TYPES[ext] = type;
}
const shotTypeForPath = (p) =>
  DROP_EXT_TYPES[(p.split(".").pop() || "").toLowerCase()] || null;
const isFileDrag = (e) => !!e.dataTransfer?.types?.includes("Files");
// Resolve dropped File objects to absolute paths + shot types. Unsupported
// extensions are skipped silently.
const droppedMediaFiles = (e) => {
  const api = mediaApi();
  if (!api?.pathForFile) return [];
  const out = [];
  for (const f of e.dataTransfer?.files || []) {
    const p = api.pathForFile(f);
    const type = p ? shotTypeForPath(p) : null;
    if (p && type) {
      out.push({ path: p, name: f.name || p.split(/[\\/]/).pop(), type });
    }
  }
  return out;
};

const SHOT_TYPE_NAMES = {
  image: "Image",
  video: "Video",
  text: "Text",
  audio: "Audio",
  camera: "Camera",
  mic: "Microphone",
  crowd: "Crowd (clap)",
  ppt: "PowerPoint",
};

/** Small stroke icon per shot type (Wirecast shot-card identity). */
function TypeIcon({ type, size = 14 }) {
  const p = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  switch (type) {
    case "image":
      return (
        <svg {...p}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m4 18 5-5 3 3 4-4 4 4" />
        </svg>
      );
    case "video":
      return (
        <svg {...p}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "text":
      return (
        <svg {...p}>
          <path d="M5 6V4h14v2M12 4v16M9 20h6" />
        </svg>
      );
    case "audio":
      return (
        <svg {...p}>
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
      );
    case "camera":
      return (
        <svg {...p}>
          <rect x="3" y="7" width="18" height="13" rx="2" />
          <path d="M8 7l1.5-2.5h5L16 7" />
          <circle cx="12" cy="13.5" r="3.5" />
        </svg>
      );
    case "mic":
      return (
        <svg {...p}>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      );
    case "crowd":
      return (
        <svg {...p}>
          <path d="M8 11V6a1.5 1.5 0 0 1 3 0v4M11 10V4a1.5 1.5 0 0 1 3 0v6M14 11V6a1.5 1.5 0 0 1 3 0v5" />
          <path d="M7 11a2 2 0 0 0-4 0v3a7 7 0 0 0 14 0v-1" />
          <path d="M17 11a2 2 0 0 1 4 0v1" />
        </svg>
      );
    case "ppt":
      return (
        <svg {...p}>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M12 16v4M8 20h8" />
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
        </svg>
      );
  }
}

function SpeakerIcon({ muted, size = 12 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H2v6h4l5 4z" fill={muted ? "none" : "currentColor"} />
      {muted ? (
        <>
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </>
      ) : (
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      )}
    </svg>
  );
}

/** Lyric lines for a text shot: plain text lines, or LRC cues with tags stripped. */
function textLines(shot) {
  const raw = shot.mode === "lrc" ? shot.lrc || "" : shot.text || "";
  return raw
    .split("\n")
    .map((l) => l.replace(/^(\s*\[[^\]]*\])+\s*/, "").trim())
    .filter(Boolean);
}

function shotSnippet(shot) {
  switch (shot.type) {
    case "text": {
      const lines = textLines(shot);
      if (shot.mode === "lrc") {
        const n = (shot.lrc || "").split("\n").filter((l) => /^\s*\[\d{1,2}:\d{1,2}/.test(l)).length;
        return n ? `timed lyrics · ${n} cues` : "timed lyrics · empty";
      }
      return lines.length ? `text · ${lines.length} line${lines.length === 1 ? "" : "s"}` : "empty text";
    }
    case "image":
    case "video":
    case "audio":
      return shot.media?.name || "no file";
    case "camera":
      return shot.facingMode === "environment" ? "back camera" : "camera";
    case "mic":
      return "microphone";
    case "crowd":
      return `clap hands · ${shot.beatSync === "auto" ? "music beat" : `${shot.clapsPerSec ?? 2}/s`}${shot.handsOpen || shot.handsClap ? " · custom" : ""}`;
    case "ppt":
      return shot.media?.name ? `${shot.media.name} · slide ${(shot.slideIndex ?? 0) + 1}` : "no file";
    default:
      return "";
  }
}

/**
 * "Screenshot" of one shot: a black stage field with the shot's real box
 * (shot.geom override or the layer track's x/y/w/h) and the shot's real
 * styling — so the chip shows what the shot looks like and where it sits.
 */
function TextShotThumb({ shot, layer }) {
  const g = shot.geom || layer || {};
  const x = g.x ?? 0;
  const y = g.y ?? 0;
  const w = g.w ?? 100;
  const h = g.h ?? 100;

  const isScroll = shot.mode === "scroll";
  const allLines = isScroll
    ? [(shot.text || shot.title || "").replace(/\s*\n\s*/g, " • ").trim()].filter(Boolean)
    : textLines(shot);
  const MAX_THUMB_LINES = 30;
  const shown = allLines.slice(0, MAX_THUMB_LINES);
  const hiddenCount = allLines.length - shown.length;
  const hasTitle = !!shot.title && !isScroll;

  // Uniform zoom of the 1920x1080 stage into the ~72px thumb, exaggerated
  // ~2.2x for readability — every px-valued style scales by the same factor
  // so proportions stay faithful to the preview.
  const k = 0.15;
  const lineHeight = shot.lineHeight || 1.3;
  let fontSize = (shot.fontSize || 64) * k;

  // Always shrink-to-fit so the thumbnail shows the FULL text like a
  // screenshot of the monitor region — two passes because chars-per-line
  // depends on the font size we're solving for.
  {
    const boxWPx = (w / 100) * 112; // ~112px thumb width
    const boxHPx = (h / 100) * 72;
    const avail = boxHPx - (shot.boxBg ? boxHPx * 0.04 : 0);
    for (let pass = 0; pass < 2; pass++) {
      const charsPerLine = Math.max(1, Math.floor(boxWPx / (fontSize * 0.55)));
      let rows = (hasTitle ? 1 : 0) + (hiddenCount > 0 ? 1 : 0);
      for (const ln of shown) rows += Math.max(1, Math.ceil(ln.length / charsPerLine));
      const need = fontSize * lineHeight * Math.max(rows, 1);
      if (need <= avail || avail <= 0) break;
      fontSize = Math.max(3, fontSize * (avail / need));
    }
  }

  const shadows = [];
  if (shot.outline) {
    shadows.push(
      outlineShadow(Math.max(0.4, (shot.outlineSize || 2) * k), shot.outlineColor || "rgba(0,0,0,0.92)")
    );
  }
  if (shot.shadow) {
    shadows.push(
      `0 ${(shot.shadowOffset ?? 4) * k}px ${(shot.shadowBlur ?? 18) * k}px rgba(0,0,0,0.65)`
    );
  }

  const justify =
    shot.valign === "top" ? "flex-start" : shot.valign === "bottom" ? "flex-end" : "center";
  const wrap = shot.wrap !== false;

  return (
    <div className={styles.shotStagePrev}>
      <div
        style={{
          position: "absolute",
          left: `${x}%`,
          top: `${y}%`,
          width: `${w}%`,
          height: `${h}%`,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          justifyContent: justify,
          opacity: layer?.opacity ?? 1,
          background: shot.boxBg ? shot.boxColor || "rgba(0,0,0,0.55)" : undefined,
          borderRadius: shot.boxBg ? 3 : undefined,
          padding: shot.boxBg ? "2% 3%" : undefined,
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            width: "100%",
            opacity: shot.textOpacity ?? 1,
            fontFamily: shot.fontFamily || "sans-serif",
            fontSize: `${fontSize}px`,
            fontWeight: shot.bold ? 700 : 400,
            fontStyle: shot.italic ? "italic" : "normal",
            color: shot.color || "#fff",
            lineHeight: shot.lineHeight || 1.3,
            letterSpacing: `${(shot.letterSpacing || 0) * k}px`,
            textAlign: shot.align || "center",
            whiteSpace: wrap ? "normal" : "nowrap",
            overflowWrap: wrap ? "break-word" : "normal",
            textShadow: shadows.length ? shadows.join(", ") : undefined,
          }}
        >
          {hasTitle && (
            <div style={{ fontSize: "0.6em", opacity: 0.8, color: shot.titleColor || undefined }}>
              {shot.title}
            </div>
          )}
          {shown.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
          {hiddenCount > 0 && <div style={{ opacity: 0.6 }}>+{hiddenCount} more…</div>}
          {!shown.length && <span style={{ opacity: 0.5 }}>No text</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * Shot content preview — fills the chip's preview area.
 * Media shots show their thumbnail; text shots show a styled miniature of
 * their stage placement; audio/camera/mic show a large type icon.
 */
function ShotThumb({ shot, layer }) {
  const src = mediaUrl(shot.media?.path);
  if (shot.type === "image" && src) {
    return <img className={styles.shotThumb} src={src} alt="" draggable={false} />;
  }
  if (shot.type === "video" && src) {
    return <video className={styles.shotThumb} src={src} muted playsInline preload="metadata" />;
  }
  if (shot.type === "text") {
    return <TextShotThumb shot={shot} layer={layer} />;
  }
  return (
    <span className={styles.shotIcon} data-type={shot.type}>
      <TypeIcon type={shot.type} size={30} />
    </span>
  );
}

function LayerSettingsBar({ layer, layerIndex, layerCount, onPatchLayer, onPatchShot, onRemoveLayer, onDuplicateLayer, onMoveLayer }) {
  // Position/size lives on the ACTIVE shot now — the layer track no longer
  // owns a geometry box. Controls below edit that shot's `geom`.
  const shot = layer.shots?.find((s) => s.id === layer.activeShot) || layer.shots?.[0] || null;
  const geoShot = shot && GEO_SHOT_TYPES.has(shot.type) ? shot : null;
  const g = { x: 0, y: 0, w: 100, h: 100, ...(geoShot?.geom || {}) };
  const patchGeom = (patch) =>
    geoShot && onPatchShot?.(layer.id, geoShot.id, { geom: { ...g, ...patch } });
  return (
    <div className={styles.layerMenuBody}>
      <input
        className={styles.textInput}
        value={layer.name || ""}
        placeholder="Layer name"
        onChange={(e) => onPatchLayer(layer.id, { name: e.target.value })}
      />
      <label className={styles.chk} title="Layer opacity">
        Opacity
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={layer.opacity ?? 1}
          onChange={(e) => onPatchLayer(layer.id, { opacity: Number(e.target.value) })}
          style={{ width: 80 }}
        />
        <span className={styles.mono}>{Math.round((layer.opacity ?? 1) * 100)}%</span>
      </label>
      {geoShot ? (
        <div className={styles.geomGrid} title={`Position of "${geoShot.name || "active shot"}"`}>
            {(["x", "y", "w", "h"]).map((k) => (
              <label key={k} className={styles.geomCell}>
                <span>{k.toUpperCase()}</span>
                <input
                  className={styles.numInput}
                  type="number"
                  min={0}
                  max={100}
                  value={g[k] ?? 0}
                  onChange={(e) =>
                    patchGeom({ [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })
                  }
                />
              </label>
            ))}
        </div>
      ) : (
        <span className={styles.mono} title="Add a visual shot (image/video/text/camera) to position it">
          position: per-shot
        </span>
      )}
      <div className={styles.btnRow}>
        <button className={styles.miniBtn} disabled={layerIndex >= layerCount - 1} onClick={() => onMoveLayer(layer.id, 1)}>▲ Fwd</button>
        <button className={styles.miniBtn} disabled={layerIndex <= 0} onClick={() => onMoveLayer(layer.id, -1)}>▼ Back</button>
        <button className={styles.miniBtn} onClick={() => onDuplicateLayer(layer.id)}>Duplicate</button>
        <button className={`${styles.miniBtn} ${styles.btnDanger}`} onClick={() => onRemoveLayer(layer.id)}>Delete</button>
      </div>
    </div>
  );
}

function LayerBand({
  layer,
  layerIndex,
  layerCount,
  selShot,
  onSelectShot,
  onPatchLayer,
  onPatchShot,
  onAddShot,
  onDuplicateShot,
  onRemoveShot,
  onMoveShot,
  onDropFiles,
  onRemoveLayer,
  onDuplicateLayer,
  onMoveLayer,
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPos, setSettingsPos] = useState(null); // { left, bottom } viewport coords
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPos, setPickerPos] = useState(null); // { left, bottom } viewport coords
  const [dragId, setDragId] = useState(null); // shot id being dragged
  const [dropHint, setDropHint] = useState(null); // { id, side } | { append: true }
  const [fileOver, setFileOver] = useState(false); // OS file drag over the band
  const shots = layer.shots || [];
  // One effective visibility state: either legacy `visible:false` or the
  // Clear-Live `previewOff` flag takes the layer off screen. The single
  // toggle always restores both flags when showing.
  const hidden = layer.visible === false || !!layer.previewOff;
  const locked = !!layer.locked;
  const toggleHidden = () =>
    onPatchLayer(
      layer.id,
      hidden ? { visible: true, previewOff: false } : { previewOff: true }
    );

  const pickShotType = async (type) => {
    setPickerOpen(false);
    await onAddShot(layer.id, type);
  };

  const shotDragStart = (e, s) => {
    e.dataTransfer.setData(
      "application/x-fp-shot",
      JSON.stringify({ layerId: layer.id, shotId: s.id })
    );
    e.dataTransfer.effectAllowed = "move";
    setDragId(s.id);
  };

  const shotDragEnd = () => {
    setDragId(null);
    setDropHint(null);
  };

  // Drop on a chip: left half inserts before it, right half after it.
  // Handles both internal shot moves and OS file drops.
  const shotDrop = (e, s) => {
    e.preventDefault();
    e.stopPropagation();
    const raw = e.dataTransfer.getData("application/x-fp-shot");
    setDropHint(null);
    const i = shots.findIndex((x) => x.id === s.id);
    const r = e.currentTarget.getBoundingClientRect();
    const before = e.clientX < r.left + r.width / 2;
    if (raw) {
      try {
        const d = JSON.parse(raw);
        onMoveShot?.(d.layerId, d.shotId, layer.id, i + (before ? 0 : 1));
      } catch {
        /* malformed drag payload */
      }
      return;
    }
    if (locked || !isFileDrag(e)) return;
    const files = droppedMediaFiles(e);
    if (files.length) onDropFiles?.(layer.id, files, i + (before ? 0 : 1));
  };

  return (
    <div
      className={`${styles.band} ${hidden ? styles.bandOff : ""} ${locked ? styles.bandLocked : ""} ${fileOver ? styles.bandFileOver : ""}`}
      onDragOver={(e) => {
        // OS file drops land here when they miss the shots row (e.g. the
        // layer label) — append them as new shots. Internal shot drags are
        // handled deeper and never reach this handler as "Files".
        if (locked || !isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setFileOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFileOver(false);
      }}
      onDrop={(e) => {
        if (locked || !isFileDrag(e)) return;
        e.preventDefault();
        setFileOver(false);
        const files = droppedMediaFiles(e);
        if (files.length) onDropFiles?.(layer.id, files, null);
      }}
    >
      <div className={styles.bandMain}>
        <div
          className={styles.bandMeta}
          title={hidden ? "Show layer on screen" : "Hide layer from screen"}
          onClick={toggleHidden}
        >
          <span className={styles.bandBadge}>L{layerCount - layerIndex}</span>
          <span className={styles.bandName}>
            {locked && <span title="Locked">🔒</span>}
            {layer.name || layer.type}
            {hidden && <span className={styles.bandOffTag}>OFF</span>}
            <span className={styles.bandCount}>{shots.length}</span>
          </span>
          <span className={styles.bandBtns} onClick={(e) => e.stopPropagation()}>
            <button
              title={locked ? "Unlock layer" : "Lock layer (no shot edits/drag)"}
              className={locked ? styles.miniBtnActive : ""}
              onClick={() => onPatchLayer(layer.id, { locked: !locked })}
            >
              {locked ? "🔒" : "🔓"}
            </button>
            <button
              title={hidden ? "Show layer on screen" : "Hide layer from screen"}
              className={hidden ? styles.bandOffBtn : ""}
              onClick={toggleHidden}
            >
              {hidden ? "○" : "●"}
            </button>
            <button
              title={settingsOpen ? "Close layer settings" : "Layer settings"}
              className={settingsOpen ? styles.miniBtnActive : ""}
              onClick={(e) => {
                if (settingsOpen) {
                  setSettingsOpen(false);
                  return;
                }
                const r = e.currentTarget.getBoundingClientRect();
                setSettingsPos({
                  left: Math.max(4, Math.min(r.left, window.innerWidth - 340)),
                  bottom: window.innerHeight - r.top + 4,
                });
                setSettingsOpen(true);
              }}
            >
              ⚙
            </button>
          </span>
        </div>

        <div
          className={`${styles.bandShots} ${dropHint?.append ? styles.bandShotsDrop : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = isFileDrag(e) ? "copy" : "move";
            if (!locked) setDropHint({ append: true });
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDropHint(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            const raw = e.dataTransfer.getData("application/x-fp-shot");
            setDropHint(null);
            if (!raw) return;
            try {
              const d = JSON.parse(raw);
              onMoveShot?.(d.layerId, d.shotId, layer.id, shots.length);
            } catch {
              /* malformed drag payload */
            }
          }}
        >
          {shots.map((s) => {
            const active = s.id === layer.activeShot;
            const selected = selShot?.layerId === layer.id && selShot?.shotId === s.id;
            const hint = dropHint?.id === s.id ? dropHint.side : null;
            const audioCapable = AUDIO_TYPES.has(s.type);
            return (
              <div
                key={s.id}
                className={`${styles.shotChip} ${active ? styles.shotChipActive : ""} ${selected ? styles.shotChipSel : ""} ${dragId === s.id ? styles.shotChipDragging : ""} ${hint === "before" ? styles.shotChipDropBefore : ""} ${hint === "after" ? styles.shotChipDropAfter : ""} ${s.muted ? styles.shotChipMuted : ""}`}
                draggable={!locked}
                onDragStart={(e) => shotDragStart(e, s)}
                onDragEnd={shotDragEnd}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = isFileDrag(e) ? "copy" : "move";
                  const r = e.currentTarget.getBoundingClientRect();
                  setDropHint({
                    id: s.id,
                    side: e.clientX < r.left + r.width / 2 ? "before" : "after",
                  });
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) {
                    setDropHint((h) => (h?.id === s.id ? null : h));
                  }
                }}
                onDrop={(e) => shotDrop(e, s)}
                onClick={() => onSelectShot(layer.id, s.id)}
                title={`${s.name || "Shot"} — ${shotSnippet(s)} (drag to reorder · drop files to insert here)`}
              >
                <div className={styles.shotChipPrev}>
                  <ShotThumb shot={s} layer={layer} />
                  <span className={styles.shotChipDot} data-on={active || undefined} title={active ? "Active shot" : ""}>
                    {active ? "●" : ""}
                  </span>
                  {audioCapable && (
                    <button
                      className={`${styles.shotChipMute} ${s.muted ? styles.shotChipMuteOn : ""}`}
                      title={s.muted ? "Unmute shot audio" : "Mute shot audio"}
                      aria-label={s.muted ? "Unmute shot audio" : "Mute shot audio"}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPatchShot?.(layer.id, s.id, { muted: !s.muted });
                      }}
                    >
                      <SpeakerIcon muted={!!s.muted} />
                    </button>
                  )}
                  <span className={styles.shotChipBtns} onClick={(e) => e.stopPropagation()}>
                    <button title="Duplicate shot" onClick={() => onDuplicateShot(layer.id, s.id)}>⧉</button>
                    <button title="Delete shot" onClick={() => onRemoveShot(layer.id, s.id)}>✕</button>
                  </span>
                </div>
                <span className={styles.shotChipName}>{s.name || "Shot"}</span>
                <span className={styles.shotChipSub}>{shotSnippet(s)}</span>
              </div>
            );
          })}

          <div className={styles.addShotWrap}>
            <button
              className={styles.addShotBtn}
              title={locked ? "Layer is locked" : "Add shot to this layer — or drop media files anywhere on the layer"}
              disabled={locked}
              onClick={(e) => {
                if (pickerOpen) {
                  setPickerOpen(false);
                  return;
                }
                const r = e.currentTarget.getBoundingClientRect();
                setPickerPos({
                  left: Math.max(4, Math.min(r.left, window.innerWidth - 170)),
                  bottom: window.innerHeight - r.top + 4,
                });
                setPickerOpen(true);
              }}
            >
              + Shot
            </button>
            {pickerOpen &&
              createPortal(
                <>
                  <div className={styles.menuBackdrop} onClick={() => setPickerOpen(false)} />
                  <div className={styles.typeMenu} style={pickerPos || {}}>
                    {SHOT_GROUPS.map(([group, items]) => (
                      <div key={group} className={styles.typeMenuGroup}>
                        <div className={styles.typeMenuHead}>{group}</div>
                        {items.map(([type, label]) => (
                          <button
                            key={type}
                            className={styles.typeMenuItem}
                            onClick={() => pickShotType(type)}
                          >
                            <TypeIcon type={type} size={13} />
                            {SHOT_TYPE_NAMES[type] || label}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                </>,
                document.body
              )}
          </div>
        </div>
      </div>

      {settingsOpen &&
        createPortal(
          <>
            <div className={styles.menuBackdrop} onClick={() => setSettingsOpen(false)} />
            <div className={styles.layerMenu} style={settingsPos || {}}>
              <LayerSettingsBar
                layer={layer}
                layerIndex={layerIndex}
                layerCount={layerCount}
                onPatchLayer={onPatchLayer}
                onPatchShot={onPatchShot}
                onRemoveLayer={onRemoveLayer}
                onDuplicateLayer={onDuplicateLayer}
                onMoveLayer={onMoveLayer}
              />
            </div>
          </>,
          document.body
        )}
    </div>
  );
}

const DECK_H_KEY = "fp-deck-height";
const DECK_H_MIN = 140;

function loadDeckHeight() {
  try {
    const v = Number(localStorage.getItem(DECK_H_KEY));
    return Number.isFinite(v) && v > 0 ? v : null; // null = default 34%
  } catch {
    return null;
  }
}

/**
 * Bottom "deck": one horizontal band per layer (top of stack first).
 * Each band lists its shots as chips — mixed types allowed, one active.
 * The top edge is drag-resizable; height persists across restarts.
 */
export default function LayerList({
  layers,
  editing,
  selShot,
  onSelectShot,
  onPatchLayer,
  onPatchShot,
  onAddLayer,
  onAddShot,
  onDuplicateShot,
  onRemoveShot,
  onMoveShot,
  onDropFiles,
  onRemoveLayer,
  onDuplicateLayer,
  onMoveLayer,
}) {
  const ordered = [...(layers || [])].reverse(); // topmost layer first
  const [deckH, setDeckH] = useState(loadDeckHeight);
  const deckRef = useRef(null);

  // Drag-resize the deck height (dragging up makes it taller).
  const onDeckResizeDown = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = deckH ?? deckRef.current?.getBoundingClientRect().height ?? 240;
    const maxH = Math.max(DECK_H_MIN + 80, window.innerHeight * 0.7);
    const move = (ev) =>
      setDeckH(Math.max(DECK_H_MIN, Math.min(maxH, startH + startY - ev.clientY)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDeckH((h) => {
        if (h != null) {
          try {
            localStorage.setItem(DECK_H_KEY, String(Math.round(h)));
          } catch {
            /* storage blocked */
          }
        }
        return h;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div
      ref={deckRef}
      className={styles.deck}
      style={deckH != null ? { height: deckH } : undefined}
      // Swallow OS file drops that land outside a layer band (empty deck,
      // "+ Add layer", gaps) so Chromium can't navigate/download them.
      // Band-level handlers run first and still create the shots.
      onDragOver={(e) => {
        if (isFileDrag(e)) e.preventDefault();
      }}
      onDrop={(e) => {
        if (isFileDrag(e)) e.preventDefault();
      }}
    >
      <div
        className={styles.deckResize}
        onPointerDown={onDeckResizeDown}
        title="Drag to resize"
      />
      <div className={styles.deckHead}>
        <span className={styles.deckTitle}>Layers</span>
        {editing && (
          <span
            className={styles.editBadge}
            data-tone={
              editing === "preview"
                ? "preview"
                : editing === "streamLive" || editing === "streamPreview"
                  ? "stream"
                  : "live"
            }
          >
            Editing {COMP_LABELS[editing] || String(editing).toUpperCase()}
          </span>
        )}
      </div>
      <div className={styles.deckBody}>
        {ordered.length === 0 && (
          <div className={styles.empty}>No layers yet</div>
        )}
        {ordered.map((l) => (
          <LayerBand
            key={l.id}
            layer={l}
            layerIndex={layers.findIndex((x) => x.id === l.id)}
            layerCount={layers.length}
            selShot={selShot}
            onSelectShot={onSelectShot}
            onPatchLayer={onPatchLayer}
            onPatchShot={onPatchShot}
            onAddShot={onAddShot}
            onDuplicateShot={onDuplicateShot}
            onRemoveShot={onRemoveShot}
            onMoveShot={onMoveShot}
            onDropFiles={onDropFiles}
            onRemoveLayer={onRemoveLayer}
            onDuplicateLayer={onDuplicateLayer}
            onMoveLayer={onMoveLayer}
          />
        ))}
        <button className={styles.addLayerBtn} onClick={() => onAddLayer()}>
          + Add layer
        </button>
      </div>
    </div>
  );
}
