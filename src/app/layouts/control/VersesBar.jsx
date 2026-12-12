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
  settings: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  clear: "M18 6 6 18M6 6l12 12",
};

/**
 * Contextual button bar for the Verses workspace — sits directly under the
 * app top-nav, same pattern as the media toolbar in the Lyrics workspace.
 * `panel`/`onPanel` are owned by ControlLayout (T hotkey cycles panels).
 */
export default function VersesBar({ panel, onPanel }) {
  const { translations, translationId, setTranslationId } = useBibleBrowser();
  const state = usePresenterState();

  // Showing a new verse/text slide hands the screens back to the bible program.
  const prevSeq = useRef(null);
  useEffect(() => {
    const seq = state?.slide?.__seq;
    if (seq == null) {
      prevSeq.current = null;
      return;
    }
    if (prevSeq.current !== null && seq !== prevSeq.current) {
      window.mediaApi?.setProgramActive(false);
    }
    prevSeq.current = seq;
  }, [state?.slide?.__seq]);

  const btn = (name, label, icon) => (
    <button
      key={name}
      className={`${styles.btn} ${panel === name ? styles.btnActive : ""}`}
      onClick={() => onPanel?.(name)}
    >
      <Icon d={ICONS[icon]} />
      <span>{label}</span>
    </button>
  );

  return (
    <div className={styles.bar}>
      <span className={styles.barTitle}>Verses</span>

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

      <div className={styles.spacer} />

      <span className={styles.live} data-live={!!state?.live}>
        <span className={styles.liveDot} />
        {state?.live ? "Verse on screen" : "Standby"}
      </span>

      {btn("history", "History", "history")}
      {btn("text", "Text slides", "text")}
      {btn("settings", "Display", "settings")}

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
