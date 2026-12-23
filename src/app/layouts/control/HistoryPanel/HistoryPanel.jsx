import styles from "./HistoryPanel.module.css";
import { usePresenterState } from "../../../../shared/presenter";

export default function HistoryPanel({ onClose }) {
  const state = usePresenterState();
  const history = state?.history || [];

  const recall = (slide) => {
    window.presenter?.showVerse(slide);
    onClose();
  };

  return (
    <aside className={styles.panel} data-fp-panel>
      <div className={styles.header}>
        <span>History (this session)</span>
        <button className={styles.close} onClick={onClose}>✕</button>
      </div>
      {history.length === 0 && (
        <div className={styles.empty}>No verses shown yet this session</div>
      )}
      <div className={styles.list}>
        {history.map((h, i) => (
          <button key={`${h.reference}-${i}`} className={styles.item} onClick={() => recall(h)}>
            <span className={styles.ref}>{h.reference}</span>
            <span className={styles.meta}>
              {h.translationName}
              {h.shownAt ? ` · ${new Date(h.shownAt).toLocaleTimeString()}` : ""}
            </span>
            <span className={styles.text}>{h.text}</span>
          </button>
        ))}
      </div>
    </aside>
  );
}
