import { useState } from "react";
import { mediaApi, flatLayer } from "../../../shared/media";
import {
  CaretField, Row, Section, SliderRow,
} from "./shotUi";
import ColorPicker from "../../../shared/components/ColorPicker.jsx";
import {
  FONT_FAMILIES, CLOCK_TYPES, loadPresets, storePresets, TEXT_STYLE_FIELDS,
} from "./shotConsts";
import styles from "./MediaLayout.module.css";

async function importLyricsFile(shot, onPatch) {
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
}

/** "Content" tab for text shots: mode, file linkage, lyrics/text, LRC sync,
 *  plus the geometry card (text shots have no separate Properties tab). */
export function TextContent({ shot, layers, onPatch }) {
  const clockLayers = layers.filter((l) => {
    const f = flatLayer(l);
    return f && CLOCK_TYPES.has(f.type);
  });

  return (
    <Section title="Content" defaultOpen>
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
          <CaretField
            className={styles.textInput}
            value={(shot.text || "").replace(/\s*\n\s*/g, " ")}
            onCommit={(v) => onPatch({ text: v })}
            resetKey={shot.id}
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
            <CaretField
              className={styles.textInput}
              value={shot.title || ""}
              onCommit={(v) => onPatch({ title: v })}
              resetKey={shot.id}
              placeholder="Optional"
            />
          </Row>
          <button className={styles.btn} onClick={() => importLyricsFile(shot, onPatch)}>
            Import .lrc / .txt
          </button>
          <CaretField
            as="textarea"
            className={styles.textArea}
            rows={6}
            value={shot.lrc || ""}
            onCommit={(v) => onPatch({ lrc: v })}
            resetKey={shot.id}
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
            Highlight follows the chosen layer&apos;s playback position. Keep
            the music layer playing for sync.
          </div>
        </>
      ) : (
        <>
          <Row label="Title">
            <CaretField
              className={styles.textInput}
              value={shot.title || ""}
              onCommit={(v) => onPatch({ title: v })}
              resetKey={shot.id}
              placeholder="Optional"
            />
          </Row>
          <button className={styles.btn} onClick={() => importLyricsFile(shot, onPatch)}>
            Import .txt
          </button>
          <CaretField
            as="textarea"
            className={styles.textArea}
            rows={6}
            value={shot.text || ""}
            onCommit={(v) => onPatch({ text: v })}
            resetKey={shot.id}
            placeholder={"One line per row"}
          />
        </>
      )}
    </Section>
  );
}

/** Geometry card for text shots (they have no Properties tab). */
export function TextGeometry({ shot, layer, onPatch }) {
  const geomBox = shot.geom || {
    x: layer?.x ?? 0,
    y: layer?.y ?? 0,
    w: layer?.w ?? 100,
    h: layer?.h ?? 100,
  };
  return (
    <Section title="Geometry" defaultOpen={false}>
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
  );
}

/** "Style" tab for text shots: presets + typography + decorations. */
export function TextStyle({ shot, onPatch }) {
  const [presets, setPresets] = useState(loadPresets);
  const [presetName, setPresetName] = useState("");
  const presetNames = Object.keys(presets).sort();
  const STYLE_FIELDS = TEXT_STYLE_FIELDS;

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
    <>
      <Section title="Presets" defaultOpen={false}>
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
      </Section>

      <Section title="Font" defaultOpen>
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
          <ColorPicker value={shot.color || "#ffffff"} title="Text color" onChange={(v) => onPatch({ color: v })} />
        </Row>
        <Row label="Title color">
          <input
            type="checkbox"
            checked={!!shot.titleColor}
            onChange={(e) => onPatch({ titleColor: e.target.checked ? shot.color || "#ffffff" : "" })}
          />
          {shot.titleColor ? (
            <ColorPicker
              value={shot.titleColor}
              title="Title color"
              onChange={(v) => onPatch({ titleColor: v })}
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
              <ColorPicker
                value={shot.outlineColor || "#000000"}
                title="Outline color"
                onChange={(v) => onPatch({ outlineColor: v })}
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
            <ColorPicker value={shot.boxColor || "#000000"} title="Box color" onChange={(v) => onPatch({ boxColor: v })} />
          </Row>
        )}
      </Section>
    </>
  );
}
