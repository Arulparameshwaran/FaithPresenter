import { useEffect, useState } from "react";
import { mediaApi, flatLayer } from "../../../shared/media";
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

function Section({ title, children }) {
  return (
    <div className={styles.propSection}>
      <div className={styles.propSectionTitle}>{title}</div>
      {children}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <label className={styles.propRow}>
      <span>{label}</span>
      {children}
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
};
const LOOK_TYPES = new Set(["image", "video", "camera"]);

const fmt = (s) => {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

function Transport({ shot, onPatch }) {
  const pb = shot.playback || {};
  const dur = pb.duration || 0;
  const max = dur > 0 ? dur : 100;
  return (
    <div className={styles.transport}>
      <button className={styles.btn} onClick={() => onPatch({ playback: { playing: !pb.playing } })}>
        {pb.playing ? "❚❚" : "▶"}
      </button>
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

const GEO_TYPES = new Set(["image", "video", "text", "camera"]);

/**
 * Inline properties form for ONE shot — rendered inside the layer card.
 * `shot` is the raw shot object (its own type + payload fields).
 * `layer` is the parent track (fallback geometry seed for legacy shots).
 */
export default function ShotProps({ shot, layers, layer, onPatch }) {
  const [presets, setPresets] = useState(loadPresets);
  const [presetName, setPresetName] = useState("");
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
    const kind = type === "image" ? "image" : type === "video" ? "video" : "audio";
    const file = await mediaApi()?.pickFile(kind);
    if (file) {
      onPatch({
        media: { path: file.path, name: file.name, kind: file.kind || kind },
        name: file.name.replace(/\.[^.]+$/, ""),
        playback: { time: 0 },
      });
    }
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

      {(type === "image" || type === "video" || type === "audio") && (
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
          {(type === "image" || type === "video") && (
            <Row label="Fit">
              <select value={shot.fit || "cover"} onChange={(e) => onPatch({ fit: e.target.value })}>
                <option value="cover">Fill frame (crops edges)</option>
                <option value="contain">Fit inside (shows backdrop)</option>
                <option value="stretch">Stretch to fill (distorts)</option>
              </select>
            </Row>
          )}
          {(type === "video" || type === "audio") && <Transport shot={shot} onPatch={onPatch} />}
        </Section>
      )}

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
              <label className={styles.chk} title="Shrink the font until the text fits the layer box">
                <input type="checkbox" checked={!!shot.autoFit} onChange={(e) => onPatch({ autoFit: e.target.checked })} /> Auto-fit
              </label>
            </div>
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
    </div>
  );
}
