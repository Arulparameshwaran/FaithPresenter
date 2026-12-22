import { Row, Section, SliderRow } from "./shotUi";
import ColorPicker from "../../../shared/components/ColorPicker.jsx";
import { LOOK_DEFAULTS } from "./shotConsts";
import styles from "./MediaLayout.module.css";

// Fit select lives on the Source tab for file-backed shots; camera keeps it
// here because its Source tab is device settings.
const FIT_TYPES = new Set(["camera"]);

/**
 * "Properties" tab — placement/geometry, fill mode, color grade, crop and
 * frame/transform for visual shots. All controls patch the shot's own
 * fields; geometry lives in shot.geom (stage %).
 */
export default function ShotProperties({ shot, layer, onPatch }) {
  const type = shot.type;
  const geomBox = shot.geom || {
    x: layer?.x ?? 0,
    y: layer?.y ?? 0,
    w: layer?.w ?? 100,
    h: layer?.h ?? 100,
  };
  const patchGeom = (patch) =>
    onPatch({
      geom: {
        ...geomBox,
        ...patch,
      },
    });
  const clampGeom = (g) => ({
    x: Math.max(0, Math.min(100 - (g.w ?? 100), g.x ?? 0)),
    y: Math.max(0, Math.min(100 - (g.h ?? 100), g.y ?? 0)),
    w: g.w ?? 100,
    h: g.h ?? 100,
  });

  return (
    <>
      <Section title="Placement" defaultOpen>
        <div className={styles.geomGrid} title="This shot's position/size on the stage (% of 1920×1080)">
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
                  patchGeom({ [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })
                }
              />
            </label>
          ))}
        </div>
        {FIT_TYPES.has(type) && (
          <Row label="Fill mode">
            <select
              value={shot.fit || "cover"}
              onChange={(e) => onPatch({ fit: e.target.value })}
              title="How the media fills the shot box"
            >
              <option value="cover">Lock aspect — fill &amp; crop</option>
              <option value="contain">Lock aspect — fit inside</option>
              <option value="stretch">Stretch to fill</option>
            </select>
          </Row>
        )}
        <div className={styles.btnRow}>
          <button
            className={styles.miniBtn}
            title="Center the shot box on the stage"
            onClick={() =>
              patchGeom(
                clampGeom({
                  ...geomBox,
                  x: (100 - (geomBox.w ?? 100)) / 2,
                  y: (100 - (geomBox.h ?? 100)) / 2,
                })
              )
            }
          >
            Center
          </button>
          <button
            className={styles.miniBtn}
            title="Make the shot box cover the whole stage"
            onClick={() => onPatch({ geom: { x: 0, y: 0, w: 100, h: 100 } })}
          >
            Full stage
          </button>
          <button
            className={styles.miniBtn}
            disabled={!shot.geom}
            title="Clear the shot's own box and fall back to the layer default"
            onClick={() => onPatch({ geom: null })}
          >
            Reset position
          </button>
        </div>
        <div className={styles.hint}>
          Drag the shot on the preview monitor to move it; drag its edges to
          resize. Arrow keys nudge the selected shot.
        </div>
      </Section>

      <Section title="Color" defaultOpen={false}>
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
            <ColorPicker
              value={shot.bgColor}
              title="Backdrop color"
              onChange={(v) => onPatch({ bgColor: v })}
            />
          ) : (
            <span className={styles.mono}>none</span>
          )}
        </Row>
        <div className={styles.hint}>
          Backdrop fills letterbox areas (e.g. &quot;Fit inside&quot;) behind the media.
        </div>
        <button className={styles.btn} onClick={() => onPatch({ ...LOOK_DEFAULTS })}>
          Reset color
        </button>
      </Section>

      <Section title="Crop" defaultOpen={false}>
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
          onClick={() => onPatch({ cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 })}
        >
          Reset crop
        </button>
      </Section>

      <Section title="Frame" defaultOpen={false}>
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
            <ColorPicker
              value={shot.borderColor || "#ffffff"}
              title="Border color"
              onChange={(v) => onPatch({ borderColor: v })}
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
    </>
  );
}
