import { Row, Section, SliderRow } from "./shotUi";
import ColorPicker from "../../../shared/components/ColorPicker.jsx";
import styles from "./MediaLayout.module.css";

/**
 * "Filters" tab — blur & sharpen, drop shadow and the WebGL chroma key.
 * Crowd shots keep the historical exclusion (no sharpen, no chroma key).
 */
export default function ShotFilters({ shot, onPatch }) {
  const type = shot.type;
  const isCrowd = type === "crowd";
  return (
    <>
      <Section title="Blur & Sharpen" defaultOpen>
        <SliderRow
          label="Blur"
          value={shot.blur ?? 0}
          min={0}
          max={24}
          step={0.5}
          unit="px"
          onChange={(v) => onPatch({ blur: v })}
        />
        {!isCrowd && (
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
        <div className={styles.hint}>
          Blur runs on the GPU (CSS). Sharpen runs in the WebGL shader — it
          switches the shot to the GPU render path while active.
        </div>
      </Section>

      <Section title="Drop Shadow" defaultOpen={false}>
        <Row label="Enable">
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
              <ColorPicker
                value={shot.shadowColor || "rgba(0,0,0,0.6)"}
                title="Shadow color"
                onChange={(v) => onPatch({ shadowColor: v })}
              />
            </Row>
          </>
        )}
        <button
          className={styles.btn}
          onClick={() => onPatch({ blur: 0, sharpen: 0, shadow: false })}
        >
          Reset effects
        </button>
      </Section>

      {!isCrowd && (
        <Section title="Chroma Key" defaultOpen={false}>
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
                <ColorPicker
                  value={shot.chromaKey.color || "#00ff00"}
                  title="Chroma key color"
                  onChange={(v) =>
                    onPatch({ chromaKey: { ...shot.chromaKey, color: v } })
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
  );
}
