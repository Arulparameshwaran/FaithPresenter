import styles from "./SettingsPanel/SettingsPanel.module.css";
import StreamSection from "./SettingsPanel/StreamSection.jsx";

/**
 * YouTube Live streaming panel — a sibling of Settings/History/Text, opened
 * from the Verses bar, the top toolbar, or the app menu. Hosts the same
 * StreamSection that used to live under Settings → Stream.
 */
export default function StreamPanel({ onClose }) {
  return (
    <aside className={styles.panel} data-fp-panel>
      <div className={styles.header}>
        <span>YouTube Live</span>
        <button className={styles.close} onClick={onClose}>✕</button>
      </div>
      <div className={styles.scrollBody}>
        <StreamSection />
      </div>
    </aside>
  );
}
