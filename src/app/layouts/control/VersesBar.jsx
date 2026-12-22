import { useEffect, useRef } from "react";
import styles from "./VersesBar.module.css";
import { useBibleBrowser } from "./bibleBrowser";
import { usePresenterState } from "../../../shared/presenter";

function Icon({ d, size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  history: "M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 3",
  text: "M4 7V5h16v2M9 20h6M12 5v15",
  clear: "M18 6 6 18M6 6l12 12",
};

/**
 * Contextual button bar for the Verses workspace — sits directly under the
 * app header, same pattern as the media toolbar in the Lyrics workspace.
 * Global Settings/Stream live in the top Toolbar (no duplicates here);
 * `panel`/`onPanel` are owned by ControlLayout (T hotkey cycles panels).
 */
export default function VersesBar({ panel, onPanel }) {
  const { translations, translationId, setTranslationId } = useBibleBrowser();
  const state = usePresenterState();

  // Showing a new verse/text slide hands the LOCAL screens back to the bible
  // program; streamLive keeps its own independent program state.
  const prevSeq = useRef(null);
  useEffect(() => {
    const seq = state?.slide?.__seq;
    if (seq == null) {
      prevSeq.current = null;
      return;
    }
    if (prevSeq.current !== null && seq !== prevSeq.current) {
      window.mediaApi?.setProgramActive("localLive", false);
    }
    prevSeq.current = seq;
  }, [state?.slide?.__seq]);

  const btn = (name, label, icon) => (
    <button
      key={name}
      className={`${styles.btn} ${panel === name ? styles.btnActive : ""}`}
      onClick={() => onPanel?.(name)}
      aria-pressed={panel === name}
    >
      <Icon d={ICONS[icon]} />
      <span>{label}</span>
    </button>
  );

  return (
    <div className={styles.bar}>
      <label className={styles.translation}>
        <span className={styles.barTitle}>Translation</span>
        <select
          className={styles.select}
          value={translationId}
          onChange={(e) => setTranslationId(e.target.value)}
          title="Bible translation"
        >
          {translations.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>

      <div className={styles.spacer} />

      <div className={styles.group}>
        {btn("history", "History", "history")}
        {btn("text", "Text slides", "text")}
      </div>

      <span className={styles.divider} />

      <button
        className={`${styles.btn} ${styles.btnClear}`}
        onClick={() => window.presenter?.clearScreen()}
        title="Clear the screens (Esc)"
      >
        <Icon d={ICONS.clear} />
        <span>Clear</span>
      </button>
    </div>
  );
}
