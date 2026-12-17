import { mediaApi } from "../../../shared/media";
import { codeLabel } from "./hotkeys";
import styles from "./MediaLayout.module.css";

/**
 * Transition picker — lives in the PREVIEW monitor's bottom bar since it
 * describes what the next TAKE will do. Rendered inside a .monitorBar.
 */
export function TransitionControls({ state }) {
  const api = mediaApi();
  const transition = state?.transition || { type: "cut", durationMs: 600 };
  return (
    <div className={styles.monitorControls}>
      <span className={styles.dockLabel} title="Transition used by TAKE and by the Verses/Lyrics program switch">
        Transition
      </span>
      <select
        className={styles.dockSelect}
        value={transition.type}
        onChange={(e) => api?.setTransition({ type: e.target.value })}
      >
        <option value="cut">Cut</option>
        <option value="fade">Fade</option>
        <optgroup label="Slide">
          <option value="slide-left">Slide Left</option>
          <option value="slide-right">Slide Right</option>
          <option value="slide-up">Slide Up</option>
          <option value="slide-down">Slide Down</option>
        </optgroup>
        <optgroup label="Wipe">
          <option value="wipe-left">Wipe Left</option>
          <option value="wipe-right">Wipe Right</option>
          <option value="wipe-up">Wipe Up</option>
          <option value="wipe-down">Wipe Down</option>
        </optgroup>
      </select>
      {transition.type !== "cut" && (
        <>
          <input
            type="range"
            min={100}
            max={3000}
            step={50}
            value={transition.durationMs}
            onChange={(e) => api?.setTransition({ durationMs: Number(e.target.value) })}
            style={{ width: 90 }}
          />
          <span className={styles.mono}>{transition.durationMs}ms</span>
        </>
      )}
    </div>
  );
}

/**
 * LIVE monitor bottom bar — Clear Live and the big TAKE LIVE button,
 * scoped to what is actually on air.
 */
export function LiveDock({ onTake, hotkeys }) {
  const api = mediaApi();

  return (
    <div className={styles.monitorBar} onClick={(e) => e.stopPropagation()}>
      <div className={styles.monitorControls}>
        <span className={styles.spacer} />

        <button className={styles.btn} onClick={() => api?.clearLive()}>
          Clear Live
        </button>
        <button
          className={styles.takeBtn}
          onClick={onTake}
          title={`Copy Preview → Live (${codeLabel(hotkeys?.take)})`}
        >
          ● TAKE LIVE
        </button>
      </div>
    </div>
  );
}
