import { useEffect, useState } from "react";
import { mediaApi, flatLayer } from "../../../shared/media";
import { useBeatTempo } from "../mediaout/beatBus";
import styles from "./MediaLayout.module.css";

const FONT_FAMILIES = [
  { label: "Tamil – Sans", value: '"Noto Sans Tamil","Noto Serif Tamil","Latha","Nirmala UI",sans-serif' },
  { label: "Tamil – Serif", value: '"Noto Serif Tamil","Noto Sans Tamil","Latha","Nirmala UI",serif' },
  { label: "English – Sans", value: '"Noto Sans","Segoe UI",Arial,sans-serif' },
  { label: "English – Serif", value: 'Georgia,"Times New Roman",serif' },
  { label: "Monospace", value: 'Consolas,"Courier New",monospace' },
];

const CLOCK_TYPES = new Set(["audio", "video"]);

// ---- Text style presets (renderer-local, persisted in localStorage) ----
const PRESET_KEY = "faithPresenter.textStylePresets";
const STYLE_FIELDS = [
  "fontFamily", "fontSize", "color", "titleColor", "align", "valign",
  "bold", "italic", "outline", "outlineSize", "outlineColor",
  "shadow", "shadowOffset", "shadowBlur",
  "textOpacity", "lineHeight", "letterSpacing", "wrap", "autoFit",
  "boxBg", "boxColor", "lrcDimOpacity", "scrollSpeed",
];

function loadPresets() {
  try {
    return JSON.parse(localStorage.getItem(PRESET_KEY)) || {};
  } catch {
    return {};
  }
}

function storePresets(presets) {
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(presets));
  } catch {
    /* storage full/blocked — presets just won't persist */
  }
}

// Collapsed-state for property sections, shared across all Section instances
// and persisted — a single module-level map so toggles don't clobber each
// other when several sections write back their own snapshot.
const SECTIONS_KEY = "fp-shotprops-sections";
const sectionOpen = (() => {
  try {
    return JSON.parse(localStorage.getItem(SECTIONS_KEY)) || {};
  } catch {
    return {};
  }
})();

function Section({ title, children }) {
  const [open, setOpen] = useState(() => sectionOpen[title] !== false);
  const toggle = () => {
    const next = !open;
    sectionOpen[title] = next;
    setOpen(next);
    try {
      localStorage.setItem(SECTIONS_KEY, JSON.stringify(sectionOpen));
    } catch {
      /* storage blocked */
    }
  };
  return (
    <div className={styles.propSection}>
      <button type="button" className={styles.propSectionHead} onClick={toggle}>
        <span className={styles.propSectionTitle}>{title}</span>
        <span className={styles.propSectionChevron}>{open ? "▾" : "▸"}</span>
      </button>
      {open && <div className={styles.propSectionBody}>{children}</div>}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <label className={styles.propRow}>
      <span>{label}</span>
      <div className={styles.propControls}>{children}</div>
    </label>
  );
}

/**
 * Slider + synced numeric input. `factor` scales the typed value vs the
 * stored one (factor 100 = the box shows/edits percents of a 0..1 value).
 */
function SliderRow({ label, value, min, max, step = 0.01, unit = "", factor = 1, onChange }) {
  const numMin = min * factor;
  const numMax = max * factor;
  const shown = +(value * factor).toFixed(2);
  const commit = (raw) => {
    const v = Math.max(numMin, Math.min(numMax, Number(raw)));
    if (Number.isFinite(v)) onChange(v / factor);
  };
  return (
    <Row label={label}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ flex: 1 }}
      />
      <input
        className={styles.numInput}
        type="number"
        min={numMin}
        max={numMax}
        step={step * factor}
        value={shown}
        onChange={(e) => commit(e.target.value)}
      />
      {unit ? <span className={styles.mono}>{unit}</span> : null}
    </Row>
  );
}

const LOOK_DEFAULTS = {
  brightness: 1,
  contrast: 1,
  saturate: 1,
  hue: 0,
  grayscale: 0,
  sepia: 0,
  invert: 0,
  bgColor: "",
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
  blur: 0,
  sharpen: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
  radius: 0,
  vignette: 0,
  shadow: false,
  shadowBlur: 16,
  shadowDX: 0,
  shadowDY: 8,
  shadowColor: "rgba(0,0,0,0.6)",
  borderWidth: 0,
  borderColor: "",
  chromaKey: null,
};
const LOOK_TYPES = new Set(["image", "video", "camera", "crowd", "ppt"]);

const fmt = (s) => {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

function Transport({ shot, onPatch, canPlay = true }) {
  const pb = shot.playback || {};
  const dur = pb.duration || 0;
  const max = dur > 0 ? dur : 100;
  return (
    <div className={styles.transport}>
      {canPlay && (
        <button className={styles.btn} onClick={() => onPatch({ playback: { playing: !pb.playing } })}>
          {pb.playing ? "❚❚" : "▶"}
        </button>
      )}
      <input
        type="range"
        min={0}
        max={max}
        step={0.1}
        value={Math.min(pb.time || 0, max)}
        onChange={(e) => onPatch({ playback: { time: Number(e.target.value) } })}
      />
      <span className={styles.time}>
        {fmt(pb.time)} / {fmt(dur)}
      </span>
      <label className={styles.chk}>
        <input
          type="checkbox"
          checked={!!pb.loop}
          onChange={(e) => onPatch({ playback: { loop: e.target.checked } })}
        />
        loop
      </label>
      <label className={styles.chk} title="Playback speed">
        Speed
        <select
          value={shot.playbackRate ?? 1}
          onChange={(e) => onPatch({ playbackRate: Number(e.target.value) })}
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
            <option key={r} value={r}>
              {r}×
            </option>
          ))}
        </select>
      </label>
      <label className={styles.chk}>
        Vol
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={shot.volume ?? 1}
          onChange={(e) => onPatch({ volume: Number(e.target.value) })}
          style={{ width: 70 }}
        />
        <input
          className={styles.numInput}
          type="number"
          min={0}
          max={100}
          step={1}
          value={Math.round((shot.volume ?? 1) * 100)}
          onChange={(e) => {
            const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
            onPatch({ volume: v / 100 });
          }}
        />
        <span className={styles.mono}>%</span>
      </label>
      <label className={styles.chk}>
        <input
          type="checkbox"
          checked={!!shot.muted}
          onChange={(e) => onPatch({ muted: e.target.checked })}
        />
        mute
      </label>
    </div>
  );
}

function DeviceSelect({ kind, value, onChange }) {
  const [devices, setDevices] = useState([]);
  useEffect(() => {
    let dead = false;
    const load = () => {
      navigator.mediaDevices
        ?.enumerateDevices?.()
        .then((all) => {
          if (dead) return;
          setDevices(
            all.filter((d) =>
              kind === "video" ? d.kind === "videoinput" : d.kind === "audioinput"
            )
          );
        })
        .catch(() => {
          /* no media devices */
        });
    };
    load();
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => {
      dead = true;
      navigator.mediaDevices?.removeEventListener?.("devicechange", load);
    };
  }, [kind]);
  return (
    <select value={value || ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Default device</option>
      {devices.map((d, i) => (
        <option key={d.deviceId || i} value={d.deviceId}>
          {d.label || `${kind} ${i + 1}`}
        </option>
      ))}
    </select>
  );
}

const GEO_TYPES = new Set(["image", "video", "text", "camera", "crowd", "ppt"]);

/** Slide navigation for ppt shots — count comes from the main process. */
function PptSlideNav({ shot, onPatch }) {
  const path = shot.media?.path;
  const [info, setInfo] = useState({ path: null, count: 0 });
  useEffect(() => {
    if (!path) return;
    let dead = false;
    mediaApi()
      ?.pptSlides?.(path)
      .then((n) => {
        if (!dead) setInfo({ path, count: n || 0 });
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [path]);
  const count = info.path === path ? info.count : 0;
  const idx = shot.slideIndex ?? 0;
  const last = Math.max(0, count - 1);
  return (
    <Section title="Slides">
      <Row label="Slide">
        <button
          className={styles.btn}
          disabled={idx <= 0}
          onClick={() => onPatch({ slideIndex: Math.max(0, idx - 1) })}
        >
          ‹ Prev
        </button>
        <span className={styles.mono}>{count ? `${idx + 1} / ${count}` : `${idx + 1}`}</span>
        <button
          className={styles.btn}
          disabled={count > 0 && idx >= last}
          onClick={() => onPatch({ slideIndex: idx + 1 })}
        >
          Next ›
        </button>
      </Row>
      {count > 1 && (
        <SliderRow
          label="Jump to"
          value={Math.min(idx, last)}
          min={0}
          max={last}
          step={1}
          onChange={(v) => onPatch({ slideIndex: v })}
        />
      )}
      {!count && path && (
        <div className={styles.hint}>Counting slides… (only .pptx/.pptm supported)</div>
      )}
    </Section>
  );
}

/**
 * Inline properties form for ONE shot — rendered inside the layer card.
 * `shot` is the raw shot object (its own type + payload fields).
 * `layer` is the parent track (fallback geometry seed for legacy shots).
 */
export default function ShotProps({ shot, layers, layer, onPatch, comp }) {
  const [presets, setPresets] = useState(loadPresets);
  const [presetName, setPresetName] = useState("");
  // Crowd shots in auto beat mode show the tempo the detector hears on this
  // composition's program bus.
  const detectedBpm = useBeatTempo(shot?.type === "crowd" && shot?.beatSync === "auto" ? comp : null);
  if (!shot) return null;
  const type = shot.type;
  // Clock candidates: layers whose ACTIVE shot is audio/video
  const clockLayers = layers.filter((l) => {
    const f = flatLayer(l);
    return f && CLOCK_TYPES.has(f.type);
  });
  // Every visual shot owns its box; fall back to the layer's seed box for
  // shots that somehow lack geom (legacy data).
  const geomBox = shot.geom || {
    x: layer?.x ?? 0,
    y: layer?.y ?? 0,
    w: layer?.w ?? 100,
    h: layer?.h ?? 100,
  };

  const pickMedia = async () => {
    const kind = type === "image" ? "image" : type === "video" ? "video" : type === "ppt" ? "ppt" : "audio";
    const file = await mediaApi()?.pickFile(kind);
    if (file) {
      onPatch({
        media: { path: file.path, name: file.name, kind: file.kind || kind },
        name: file.name.replace(/\.[^.]+$/, ""),
        playback: { time: 0 },
      });
    }
  };

  const pickHands = async (slot) => {
    const file = await mediaApi()?.pickFile("image");
    if (file) onPatch({ [slot]: { path: file.path, name: file.name } });
  };

  const importLyrics = async () => {
    const file = await mediaApi()?.pickText();
    if (!file) return;
    const looksLrc = /^\s*\[\d{1,2}:\d{1,2}/m.test(file.content);
    onPatch(
      looksLrc
        ? {
            mode: "lrc",
            lrc: file.content,
            textFile: file.path || null,
            name: file.name.replace(/\.[^.]+$/, ""),
          }
        : {
            mode: "plain",
            text: file.content,
            textFile: file.path || null,
            name: file.name.replace(/\.[^.]+$/, ""),
          }
    );
  };

  const presetNames = Object.keys(presets).sort();
  const applyPreset = (name) => {
    const p = presets[name];
    if (!p) return;
    const patch = {};
    for (const k of STYLE_FIELDS) if (k in p) patch[k] = p[k];
    onPatch(patch);
  };
  const savePreset = () => {
    const name = presetName.trim();
    if (!name) return;
    const p = {};
    for (const k of STYLE_FIELDS) if (shot[k] !== undefined) p[k] = shot[k];
    const next = { ...presets, [name]: p };
    setPresets(next);
    storePresets(next);
  };
  const deletePreset = (name) => {
    if (!name || !presets[name]) return;
    const next = { ...presets };
    delete next[name];
    setPresets(next);
    storePresets(next);
    setPresetName("");
  };

  return (
    <div className={styles.shotProps}>
      <Section title="Shot">
        <Row label="Name">
          <input
            className={styles.textInput}
            value={shot.name || ""}
            onChange={(e) => onPatch({ name: e.target.value })}
          />
        </Row>
      </Section>

      {(type === "image" || type === "video" || type === "audio" || type === "ppt") && (
        <Section title="Media">
          <div className={styles.fileRow}>
            <span className={styles.fileName} title={shot.media?.path || ""}>
              {shot.media?.name || "No file"}
            </span>
            <button className={styles.btn} onClick={pickMedia}>
              {shot.media ? "Change" : "Choose…"}
            </button>
            {shot.media && (
              <button className={styles.btn} onClick={() => onPatch({ media: null, playback: { time: 0 } })}>
                Remove
              </button>
            )}
          </div>
          {(type === "image" || type === "video" || type === "ppt") && (
            <Row label="Fit">
              <select value={shot.fit || "cover"} onChange={(e) => onPatch({ fit: e.target.value })}>
                <option value="cover">Fill frame (crops edges)</option>
                <option value="contain">Fit inside (shows backdrop)</option>
                <option value="stretch">Stretch to fill (distorts)</option>
              </select>
            </Row>
          )}
          {(type === "video" || type === "audio") && (
            <Transport shot={shot} onPatch={onPatch} canPlay={comp !== "preview"} />
          )}
        </Section>
      )}

      {type === "ppt" && <PptSlideNav shot={shot} onPatch={onPatch} />}

      {LOOK_TYPES.has(type) && (
        <>
          <Section title="Color">
            <SliderRow
              label="Brightness"
              value={shot.brightness ?? 1}
              min={0}
              max={2}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ brightness: v })}
            />
            <SliderRow
              label="Contrast"
              value={shot.contrast ?? 1}
              min={0}
              max={2}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ contrast: v })}
            />
            <SliderRow
              label="Saturation"
              value={shot.saturate ?? 1}
              min={0}
              max={3}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ saturate: v })}
            />
            <SliderRow
              label="Hue shift"
              value={shot.hue ?? 0}
              min={0}
              max={360}
              step={1}
              unit="°"
              onChange={(v) => onPatch({ hue: v })}
            />
            <SliderRow
              label="Black & white"
              value={shot.grayscale ?? 0}
              min={0}
              max={1}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ grayscale: v })}
            />
            <SliderRow
              label="Sepia (warm vintage)"
              value={shot.sepia ?? 0}
              min={0}
              max={1}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ sepia: v })}
            />
            <SliderRow
              label="Negative (invert)"
              value={shot.invert ?? 0}
              min={0}
              max={1}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ invert: v })}
            />
            <Row label="Backdrop">
              <input
                type="checkbox"
                checked={!!shot.bgColor}
                onChange={(e) => onPatch({ bgColor: e.target.checked ? "#000000" : "" })}
              />
              {shot.bgColor ? (
                <input
                  type="color"
                  value={shot.bgColor}
                  onChange={(e) => onPatch({ bgColor: e.target.value })}
                />
              ) : (
                <span className={styles.mono}>none</span>
              )}
            </Row>
            <div className={styles.hint}>
              Backdrop fills letterbox areas (e.g. &quot;Contain&quot; fit) behind the media.
            </div>
            <button
              className={styles.btn}
              onClick={() => onPatch({ ...LOOK_DEFAULTS })}
            >
              Reset color
            </button>
          </Section>

          <Section title="Crop">
            {([["cropTop", "Top"], ["cropBottom", "Bottom"], ["cropRight", "Right"], ["cropLeft", "Left"]]).map(([k, label]) => (
              <SliderRow
                key={k}
                label={label}
                value={shot[k] ?? 0}
                min={0}
                max={49}
                step={1}
                unit="%"
                onChange={(v) => onPatch({ [k]: v })}
              />
            ))}
            <div className={styles.hint}>
              Crops the displayed frame from each edge — the shot box stays put.
            </div>
            <button
              className={styles.btn}
              onClick={() =>
                onPatch({ cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 })
              }
            >
              Reset crop
            </button>
          </Section>

          <Section title="Frame">
            <SliderRow
              label="Opacity"
              value={shot.opacity ?? 1}
              min={0}
              max={1}
              step={0.01}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ opacity: v })}
            />
            <SliderRow
              label="Rotate"
              value={shot.rotate ?? 0}
              min={-180}
              max={180}
              step={1}
              unit="°"
              onChange={(v) => onPatch({ rotate: v })}
            />
            <div className={styles.propRow}>
              <span>Flip</span>
              <div className={styles.propControls}>
                <label className={styles.chk}>
                  <input
                    type="checkbox"
                    checked={!!shot.flipH}
                    onChange={(e) => onPatch({ flipH: e.target.checked })}
                  />
                  Mirror H
                </label>
                <label className={styles.chk}>
                  <input
                    type="checkbox"
                    checked={!!shot.flipV}
                    onChange={(e) => onPatch({ flipV: e.target.checked })}
                  />
                  Mirror V
                </label>
              </div>
            </div>
            <SliderRow
              label="Corner radius"
              value={shot.radius ?? 0}
              min={0}
              max={50}
              step={1}
              unit="%"
              onChange={(v) => onPatch({ radius: v })}
            />
            <SliderRow
              label="Border"
              value={shot.borderWidth ?? 0}
              min={0}
              max={20}
              step={1}
              unit="px"
              onChange={(v) => onPatch({ borderWidth: v })}
            />
            {shot.borderWidth > 0 && (
              <Row label="Border color">
                <input
                  type="color"
                  value={shot.borderColor || "#ffffff"}
                  onChange={(e) => onPatch({ borderColor: e.target.value })}
                />
              </Row>
            )}
            <SliderRow
              label="Vignette"
              value={shot.vignette ?? 0}
              min={0}
              max={1}
              step={0.05}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ vignette: v })}
            />
            <div className={styles.hint}>
              Frame controls are GPU-composited — cheap even on weak hardware.
              Opacity multiplies the layer opacity.
            </div>
            <button
              className={styles.btn}
              onClick={() =>
                onPatch({
                  opacity: 1,
                  rotate: 0,
                  flipH: false,
                  flipV: false,
                  radius: 0,
                  borderWidth: 0,
                  borderColor: "",
                  vignette: 0,
                })
              }
            >
              Reset frame
            </button>
          </Section>

          <Section title="Effects">
            <SliderRow
              label="Blur"
              value={shot.blur ?? 0}
              min={0}
              max={24}
              step={0.5}
              unit="px"
              onChange={(v) => onPatch({ blur: v })}
            />
            {type !== "crowd" && (
            <SliderRow
              label="Sharpen"
              value={shot.sharpen ?? 0}
              min={0}
              max={1}
              step={0.01}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ sharpen: v })}
            />
            )}
            <Row label="Drop shadow">
              <input
                type="checkbox"
                checked={!!shot.shadow}
                onChange={(e) => onPatch({ shadow: e.target.checked })}
              />
            </Row>
            {shot.shadow && (
              <>
                <SliderRow
                  label="  Blur"
                  value={shot.shadowBlur ?? 16}
                  min={0}
                  max={64}
                  step={1}
                  unit="px"
                  onChange={(v) => onPatch({ shadowBlur: v })}
                />
                <SliderRow
                  label="  Offset X"
                  value={shot.shadowDX ?? 0}
                  min={-200}
                  max={200}
                  step={1}
                  unit="px"
                  onChange={(v) => onPatch({ shadowDX: v })}
                />
                <SliderRow
                  label="  Offset Y"
                  value={shot.shadowDY ?? 8}
                  min={-200}
                  max={200}
                  step={1}
                  unit="px"
                  onChange={(v) => onPatch({ shadowDY: v })}
                />
                <Row label="  Color">
                  <input
                    type="color"
                    value={shot.shadowColor || "rgba(0,0,0,0.6)"}
                    onChange={(e) => onPatch({ shadowColor: e.target.value })}
                  />
                </Row>
              </>
            )}
            <div className={styles.hint}>
              Blur and shadow run on the GPU (CSS). Sharpen runs in the WebGL
              shader — it switches the shot to the GPU render path while active.
            </div>
            <button
              className={styles.btn}
              onClick={() =>
                onPatch({ blur: 0, sharpen: 0, shadow: false })
              }
            >
              Reset effects
            </button>
          </Section>

          {type !== "crowd" && (
          <Section title="Chroma key">
            <Row label="Enable">
              <input
                type="checkbox"
                checked={!!shot.chromaKey?.enabled}
                onChange={(e) =>
                  onPatch({
                    chromaKey: e.target.checked
                      ? { enabled: true, color: "#00ff00", tolerance: 0.4, softness: 0.08, spill: 0.7 }
                      : null,
                  })
                }
              />
            </Row>
            {shot.chromaKey?.enabled && (
              <>
                <Row label="Key color">
                  <input
                    type="color"
                    value={shot.chromaKey.color || "#00ff00"}
                    onChange={(e) =>
                      onPatch({ chromaKey: { ...shot.chromaKey, color: e.target.value } })
                    }
                  />
                </Row>
                <SliderRow
                  label="Tolerance"
                  value={shot.chromaKey.tolerance ?? 0.4}
                  min={0}
                  max={1}
                  step={0.01}
                  unit="%"
                  factor={100}
                  onChange={(v) =>
                    onPatch({ chromaKey: { ...shot.chromaKey, tolerance: v } })
                  }
                />
                <SliderRow
                  label="Edge softness"
                  value={shot.chromaKey.softness ?? 0.08}
                  min={0}
                  max={1}
                  step={0.01}
                  unit="%"
                  factor={100}
                  onChange={(v) =>
                    onPatch({ chromaKey: { ...shot.chromaKey, softness: v } })
                  }
                />
                <SliderRow
                  label="Spill suppression"
                  value={shot.chromaKey.spill ?? 0.7}
                  min={0}
                  max={1}
                  step={0.01}
                  unit="%"
                  factor={100}
                  onChange={(v) =>
                    onPatch({ chromaKey: { ...shot.chromaKey, spill: v } })
                  }
                />
                <div className={styles.hint}>
                  WebGL keying runs only while enabled (~30fps, one pass). If
                  the stage stutters on very weak GPUs, disable it — all other
                  effects stay GPU-composited.
                </div>
              </>
            )}
          </Section>
          )}
        </>
      )}

      {type === "text" && (
        <>
          <Section title="Content">
            {shot.textFile && (
              <div className={styles.fileRow} title={shot.textFile}>
                <span className={styles.fileName}>
                  ⟳ {shot.textFile.split(/[\\/]/).pop()}
                </span>
                <button
                  className={styles.btn}
                  title="Stop auto-reloading this file (keeps current text)"
                  onClick={() => onPatch({ textFile: null })}
                >
                  Unlink
                </button>
              </div>
            )}
            <Row label="Mode">
              <div className={styles.radioGroup}>
                <label>
                  <input
                    type="radio"
                    checked={shot.mode !== "lrc" && shot.mode !== "scroll"}
                    onChange={() => onPatch({ mode: "plain" })}
                  />
                  Plain
                </label>
                <label>
                  <input
                    type="radio"
                    checked={shot.mode === "lrc"}
                    onChange={() => onPatch({ mode: "lrc" })}
                  />
                  Timed (LRC)
                </label>
                <label>
                  <input
                    type="radio"
                    checked={shot.mode === "scroll"}
                    onChange={() => onPatch({ mode: "scroll" })}
                  />
                  Ticker
                </label>
              </div>
            </Row>
            {shot.mode === "scroll" ? (
              <>
                <input
                  className={styles.textInput}
                  value={(shot.text || "").replace(/\s*\n\s*/g, " ")}
                  onChange={(e) => onPatch({ text: e.target.value })}
                  placeholder="Scrolling text — lines become • separators"
                />
                <SliderRow
                  label="Speed"
                  value={shot.scrollSpeed || 160}
                  min={40}
                  max={600}
                  step={10}
                  unit="px/s"
                  onChange={(v) => onPatch({ scrollSpeed: v })}
                />
              </>
            ) : shot.mode === "lrc" ? (
              <>
                <Row label="Title">
                  <input
                    className={styles.textInput}
                    value={shot.title || ""}
                    onChange={(e) => onPatch({ title: e.target.value })}
                    placeholder="Optional"
                  />
                </Row>
                <button className={styles.btn} onClick={importLyrics}>
                  Import .lrc / .txt
                </button>
                <textarea
                  className={styles.textArea}
                  rows={6}
                  value={shot.lrc || ""}
                  onChange={(e) => onPatch({ lrc: e.target.value })}
                  placeholder={"[00:12.50]First line\n[00:18.00]Second line"}
                />
                <Row label="Sync to">
                  <select
                    value={shot.clockLayerId || ""}
                    onChange={(e) => onPatch({ clockLayerId: e.target.value || null })}
                  >
                    <option value="">Auto (first playing A/V)</option>
                    {clockLayers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name || l.type}
                      </option>
                    ))}
                  </select>
                </Row>
                <SliderRow
                  label="Dim lines"
                  value={shot.lrcDimOpacity ?? 0.45}
                  min={0}
                  max={1}
                  step={0.05}
                  unit="%"
                  factor={100}
                  onChange={(v) => onPatch({ lrcDimOpacity: v })}
                />
                <div className={styles.hint}>
                  Highlight follows the chosen layer's playback position. Keep the music layer playing for sync.
                </div>
              </>
            ) : (
              <>
                <Row label="Title">
                  <input
                    className={styles.textInput}
                    value={shot.title || ""}
                    onChange={(e) => onPatch({ title: e.target.value })}
                    placeholder="Optional"
                  />
                </Row>
                <button className={styles.btn} onClick={importLyrics}>
                  Import .txt
                </button>
                <textarea
                  className={styles.textArea}
                  rows={6}
                  value={shot.text || ""}
                  onChange={(e) => onPatch({ text: e.target.value })}
                  placeholder={"One line per row"}
                />
              </>
            )}
          </Section>
          <Section title="Style">
            <Row label="Preset">
              <select
                value=""
                onChange={(e) => {
                  applyPreset(e.target.value);
                  e.target.value = "";
                }}
              >
                <option value="">Apply saved…</option>
                {presetNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Row>
            <div className={styles.fileRow}>
              <input
                className={styles.textInput}
                placeholder="Preset name"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
              />
              <button className={styles.btn} onClick={savePreset} disabled={!presetName.trim()}>
                Save
              </button>
              <button
                className={styles.btn}
                onClick={() => deletePreset(presetName.trim())}
                disabled={!presetName.trim() || !presets[presetName.trim()]}
              >
                Del
              </button>
            </div>
            <Row label="Font">
              <select
                value={FONT_FAMILIES.find((f) => f.value === shot.fontFamily)?.value || shot.fontFamily}
                onChange={(e) => onPatch({ fontFamily: e.target.value })}
              >
                {FONT_FAMILIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Row>
            <SliderRow
              label="Size"
              value={shot.fontSize || 64}
              min={16}
              max={200}
              step={2}
              unit="px"
              onChange={(v) => onPatch({ fontSize: v })}
            />
            <Row label="Color">
              <input type="color" value={shot.color || "#ffffff"} onChange={(e) => onPatch({ color: e.target.value })} />
            </Row>
            <Row label="Title color">
              <input
                type="checkbox"
                checked={!!shot.titleColor}
                onChange={(e) => onPatch({ titleColor: e.target.checked ? shot.color || "#ffffff" : "" })}
              />
              {shot.titleColor ? (
                <input
                  type="color"
                  value={shot.titleColor}
                  onChange={(e) => onPatch({ titleColor: e.target.value })}
                />
              ) : (
                <span className={styles.mono}>same as text</span>
              )}
            </Row>
            <Row label="Align">
              <select value={shot.align || "center"} onChange={(e) => onPatch({ align: e.target.value })}>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </Row>
            <Row label="Valign">
              <select value={shot.valign || "middle"} onChange={(e) => onPatch({ valign: e.target.value })}>
                <option value="top">Top</option>
                <option value="middle">Middle</option>
                <option value="bottom">Bottom</option>
              </select>
            </Row>
            <SliderRow
              label="Opacity"
              value={shot.textOpacity ?? 1}
              min={0}
              max={1}
              step={0.05}
              unit="%"
              factor={100}
              onChange={(v) => onPatch({ textOpacity: v })}
            />
            <SliderRow
              label="Line height"
              value={shot.lineHeight || 1.3}
              min={0.8}
              max={2}
              step={0.05}
              onChange={(v) => onPatch({ lineHeight: v })}
            />
            <SliderRow
              label="Letter spacing"
              value={shot.letterSpacing || 0}
              min={-1}
              max={12}
              step={0.5}
              unit="px"
              onChange={(v) => onPatch({ letterSpacing: v })}
            />
            <div className={styles.chkRow}>
              <label className={styles.chk}>
                <input type="checkbox" checked={!!shot.bold} onChange={(e) => onPatch({ bold: e.target.checked })} /> Bold
              </label>
              <label className={styles.chk}>
                <input type="checkbox" checked={!!shot.italic} onChange={(e) => onPatch({ italic: e.target.checked })} /> Italic
              </label>
              <label className={styles.chk}>
                <input type="checkbox" checked={!!shot.outline} onChange={(e) => onPatch({ outline: e.target.checked })} /> Outline
              </label>
              <label className={styles.chk}>
                <input type="checkbox" checked={!!shot.shadow} onChange={(e) => onPatch({ shadow: e.target.checked })} /> Shadow
              </label>
              <label className={styles.chk}>
                <input type="checkbox" checked={!!shot.boxBg} onChange={(e) => onPatch({ boxBg: e.target.checked })} /> Box
              </label>
              <label className={styles.chk} title="Wrap long lines inside the box">
                <input type="checkbox" checked={shot.wrap !== false} onChange={(e) => onPatch({ wrap: e.target.checked })} /> Wrap
              </label>
            </div>
            <Row label="Fit">
              <select
                value={shot.autoFit === "fill" ? "fill" : shot.autoFit ? "shrink" : "off"}
                onChange={(e) =>
                  onPatch({
                    autoFit: e.target.value === "off" ? false : e.target.value === "fill" ? "fill" : true,
                  })
                }
              >
                <option value="off">Off</option>
                <option value="shrink">Shrink to fit</option>
                <option value="fill">Fill box</option>
              </select>
            </Row>
            {shot.outline && (
              <>
                <SliderRow
                  label="Outline size"
                  value={shot.outlineSize || 2}
                  min={0.5}
                  max={10}
                  step={0.5}
                  unit="px"
                  onChange={(v) => onPatch({ outlineSize: v })}
                />
                <Row label="Outline color">
                  <input
                    type="color"
                    value={shot.outlineColor || "#000000"}
                    onChange={(e) => onPatch({ outlineColor: e.target.value })}
                  />
                </Row>
              </>
            )}
            {shot.shadow && (
              <>
                <SliderRow
                  label="Shadow blur"
                  value={shot.shadowBlur ?? 18}
                  min={0}
                  max={60}
                  step={1}
                  unit="px"
                  onChange={(v) => onPatch({ shadowBlur: v })}
                />
                <SliderRow
                  label="Shadow drop"
                  value={shot.shadowOffset ?? 4}
                  min={0}
                  max={40}
                  step={1}
                  unit="px"
                  onChange={(v) => onPatch({ shadowOffset: v })}
                />
              </>
            )}
            {shot.boxBg && (
              <Row label="Box color">
                <input type="color" value={shot.boxColor || "#000000"} onChange={(e) => onPatch({ boxColor: e.target.value })} />
              </Row>
            )}
          </Section>
        </>
      )}

      {GEO_TYPES.has(type) && (
        <Section title="Geometry">
          <div className={styles.geomGrid} title="This shot's position/size on the stage">
            {(["x", "y", "w", "h"]).map((k) => (
              <label key={k} className={styles.geomCell}>
                <span>{k.toUpperCase()}</span>
                <input
                  className={styles.numInput}
                  type="number"
                  min={0}
                  max={100}
                  value={geomBox[k] ?? 0}
                  onChange={(e) =>
                    onPatch({
                      geom: {
                        ...geomBox,
                        [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <button
            className={styles.btn}
            disabled={!shot.geom}
            title="Clear the shot's own box and fall back to the layer default"
            onClick={() => onPatch({ geom: null })}
          >
            Reset to layer default
          </button>
        </Section>
      )}

      {type === "camera" && (
        <Section title="Camera">
          <Row label="Device">
            <DeviceSelect kind="video" value={shot.deviceId} onChange={(v) => onPatch({ deviceId: v })} />
          </Row>
          <Row label="Facing">
            <select value={shot.facingMode || "user"} onChange={(e) => onPatch({ facingMode: e.target.value })}>
              <option value="user">Front</option>
              <option value="environment">Back</option>
            </select>
          </Row>
          <div className={styles.hint}>Each output window opens its own capture of the selected camera.</div>
        </Section>
      )}

      {type === "mic" && (
        <Section title="Microphone">
          <Row label="Device">
            <DeviceSelect kind="audio" value={shot.deviceId} onChange={(v) => onPatch({ deviceId: v })} />
          </Row>
          <SliderRow
            label="Volume"
            value={shot.volume ?? 1}
            min={0}
            max={1}
            step={0.01}
            unit="%"
            factor={100}
            onChange={(v) => onPatch({ volume: v })}
          />
          <Row label="Muted">
            <input type="checkbox" checked={!!shot.muted} onChange={(e) => onPatch({ muted: e.target.checked })} />
          </Row>
          <div className={styles.hint}>
            Mic audio plays only on LIVE (through the program bus). Captured in the control window.
          </div>
        </Section>
      )}

      {type === "crowd" && (
        <Section title="Clapping hands">
          <Row label="Clap timing">
            <select
              value={shot.beatSync === "auto" ? "auto" : "manual"}
              onChange={(e) => onPatch({ beatSync: e.target.value })}
            >
              <option value="manual">Fixed claps per second</option>
              <option value="auto">Follow the music</option>
            </select>
          </Row>
          <Row label="Auto background">
            <input
              type="checkbox"
              checked={shot.autoBg !== false}
              onChange={(e) => onPatch({ autoBg: e.target.checked })}
            />
            <span className={styles.mono}>dim behind lyrics</span>
          </Row>
          {shot.beatSync === "auto" ? (
            <div className={styles.hint}>
              Claps on the detected beat of the music playing in this
              composition (preview or live)
              {detectedBpm > 0 ? ` — detected ~${detectedBpm} BPM` : ""}.
            </div>
          ) : (
            <>
              <SliderRow
                label="Claps per second"
                value={shot.clapsPerSec ?? 2}
                min={0.5}
                max={5}
                step={0.1}
                unit="/s"
                onChange={(v) => onPatch({ clapsPerSec: v })}
              />
              <div className={styles.hint}>
                Steady clap rate like a crowd keeping time — 2/sec feels
                natural, 3/sec is lively. Runs on its own, no music needed.
              </div>
            </>
          )}
          <Row label="Open hands">
            <span className={styles.fileName} title={shot.handsOpen?.path || "Bundled artwork"}>
              {shot.handsOpen?.name || "Default"}
            </span>
            <button className={styles.btn} onClick={() => pickHands("handsOpen")}>
              Choose…
            </button>
            {shot.handsOpen && (
              <button className={styles.btn} onClick={() => onPatch({ handsOpen: null })}>
                Reset
              </button>
            )}
          </Row>
          <Row label="Clap hands">
            <span className={styles.fileName} title={shot.handsClap?.path || "Bundled artwork"}>
              {shot.handsClap?.name || "Default"}
            </span>
            <button className={styles.btn} onClick={() => pickHands("handsClap")}>
              Choose…
            </button>
            {shot.handsClap && (
              <button className={styles.btn} onClick={() => onPatch({ handsClap: null })}>
                Reset
              </button>
            )}
          </Row>
          <div className={styles.hint}>
            Swap in your own transparent PNGs for a realistic look — e.g. one
            image of hands raised, one of hands clapping.
          </div>
          <Row label="Background">
            <input
              type="color"
              value={shot.bgFrom || "#2b4574"}
              onChange={(e) => onPatch({ bgFrom: e.target.value })}
              title="Top color"
            />
            <span className={styles.mono}>→</span>
            <input
              type="color"
              value={shot.bgTo || "#0a0d1a"}
              onChange={(e) => onPatch({ bgTo: e.target.value })}
              title="Bottom color"
            />
          </Row>
          <div className={styles.hint}>
            No lyrics on screen: the hands are the hero, clapping on the beat.
            Lyrics on screen: they dim into a background wash automatically
            (turn off &quot;Auto background&quot; to stay prominent). You can
            also park the shot on a layer below your text shot as a backdrop.
          </div>
        </Section>
      )}
    </div>
  );
}
