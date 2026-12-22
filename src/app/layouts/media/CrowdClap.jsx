import { useBeatTempo } from "../mediaout/beatBus";
import { mediaApi } from "../../../shared/media";
import { Row, Section, SliderRow } from "./shotUi";
import ColorPicker from "../../../shared/components/ColorPicker.jsx";
import styles from "./MediaLayout.module.css";

/** "Clap" tab for crowd shots — beat sync, rate, custom hand artwork. */
export default function CrowdClap({ shot, comp, onPatch }) {
  const detectedBpm = useBeatTempo(
    shot?.beatSync === "auto" ? comp : null
  );

  const pickHands = async (slot) => {
    const file = await mediaApi()?.pickFile("image");
    if (file) onPatch({ [slot]: { path: file.path, name: file.name } });
  };

  return (
    <Section title="Clapping hands" defaultOpen>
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
        <ColorPicker
          value={shot.bgFrom || "#2b4574"}
          title="Top color"
          onChange={(v) => onPatch({ bgFrom: v })}
        />
        <span className={styles.mono}>→</span>
        <ColorPicker
          value={shot.bgTo || "#0a0d1a"}
          title="Bottom color"
          onChange={(v) => onPatch({ bgTo: v })}
        />
      </Row>
      <div className={styles.hint}>
        No lyrics on screen: the hands are the hero, clapping on the beat.
        Lyrics on screen: they dim into a background wash automatically
        (turn off &quot;Auto background&quot; to stay prominent). You can
        also park the shot on a layer below your text shot as a backdrop.
      </div>
    </Section>
  );
}
