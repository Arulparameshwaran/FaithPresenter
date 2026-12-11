import styles from "./VersesPanel.module.css";
import { useBibleBrowser } from "../bibleBrowser";
import { usePresenterState } from "../../../../shared/presenter";

export default function VersesPanel() {
  const { verses, chapterLoading, error, showVerse, translation, book, chapter } = useBibleBrowser();
  const state = usePresenterState();
  const slide = state?.slide;

  const isActive = (v) =>
    slide?.type === "verse" &&
    slide.translationId === translation.id &&
    slide.bookCode === book &&
    slide.chapter === chapter &&
    slide.verse === v.verse;

  return (
    <section className={styles.versespanel}>
      {error && <div className={styles.error}>{error}</div>}
      {chapterLoading && <div className={styles.notice}>Loading…</div>}
      {!chapterLoading && !error && verses.length === 0 && (
        <div className={styles.notice}>No verses loaded</div>
      )}
      {verses.map((v) => (
        <button
          key={v.verse}
          className={`${styles.verse} ${isActive(v) ? styles.active : ""}`}
          onClick={() => showVerse(v)}
          title="Click to show on display"
        >
          <span className={styles.num}>{v.verse}</span>
          <span className={styles.text}>{v.text}</span>
        </button>
      ))}
    </section>
  );
}
