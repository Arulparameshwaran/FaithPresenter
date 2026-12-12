import { mediaApi } from "../../../shared/media";
import { codeLabel } from "./hotkeys";
import styles from "./MediaLayout.module.css";

export default function MediaToolbar({ state, editing, onEditing, onTake, onOpenKeys, hotkeys }) {
  const api = mediaApi();
  const transition = state?.transition || { type: "cut", durationMs: 600 };

  return (
    <header className={styles.toolbar}>
      <span className={styles.title}>Media / Lyrics</span>

      <div className={styles.seg}>
        <button
          className={`${styles.segBtn} ${editing === "preview" ? styles.segActive : ""}`}
          onClick={() => onEditing("preview")}
        >
          Preview
        </button>
        <button
          className={`${styles.segBtn} ${editing === "live" ? styles.segActive : ""}`}
          onClick={() => onEditing("live")}
        >
          Live
        </button>
      </div>

      <div className={styles.spacer} />

      <label className={styles.transLabel}>
        Transition
        <select
          value={transition.type}
          onChange={(e) => api?.setTransition({ type: e.target.value })}
        >
          <option value="cut">Cut</option>
          <option value="fade">Fade</option>
        </select>
      </label>
      {transition.type === "fade" && (
        <label className={styles.transLabel}>
          <input
            type="range"
            min={100}
            max={3000}
            step={50}
            value={transition.durationMs}
            onChange={(e) => api?.setTransition({ durationMs: Number(e.target.value) })}
            style={{ width: 90 }}
          />
          {transition.durationMs}ms
        </label>
      )}

      <button className={styles.takeBtn} onClick={onTake} title={`Copy Preview → Live (${codeLabel(hotkeys?.take)})`}>
        ● TAKE LIVE
      </button>
      <button className={styles.btn} onClick={() => api?.clearLive()}>
        Clear Live
      </button>
      <button className={styles.btn} onClick={onOpenKeys} title="Rebind keyboard shortcuts">
        ⌨ Keys
      </button>

      <button
        className={`${styles.btn} ${state?.programActive ? styles.btnOn : ""}`}
        onClick={() => api?.setProgramActive(!state?.programActive)}
        title="Show the Live composition fullscreen on all connected displays"
      >
        {state?.programActive ? "Screens: ON" : "Screens: OFF"}
      </button>

      <button
        className={`${styles.btn} ${state?.windows?.preview ? styles.btnOn : ""}`}
        onClick={() => (state?.windows?.preview ? api?.closePreview() : api?.openPreview())}
      >
        Preview ↗
      </button>
      <button
        className={`${styles.btn} ${state?.windows?.live ? styles.btnOn : ""}`}
        onClick={() => (state?.windows?.live ? api?.closeLive() : api?.openLive())}
      >
        Live ↗
      </button>
      <button className={styles.btn} onClick={() => api?.fullscreenLive()} title="Fullscreen the Live window">
        ⛶
      </button>
    </header>
  );
}
