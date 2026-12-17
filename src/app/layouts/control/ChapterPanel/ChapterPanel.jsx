import styles from "./ChapterPanel.module.css";
import { useBibleBrowser } from "../bibleBrowser";

export default function ChapterPanel() {
  const { books, book, chapter, setChapter, bookName } = useBibleBrowser();
  const meta = books.find((b) => b.code === book);
  const count = meta?.chapters ?? 0;

  const go = (n) => setChapter(Math.max(1, Math.min(count, n)));

  return (
    <aside className={styles.chapterpanel}>
      <div className={styles.heading} title={bookName || "Chapters"}>
        <span className={styles.headingText}>{bookName || "Chapters"}</span>
        {count > 0 && (
          <span className={styles.stepper}>
            <button
              className={styles.stepBtn}
              disabled={chapter <= 1}
              onClick={() => go(chapter - 1)}
              title="Previous chapter"
            >
              ‹
            </button>
            <span className={styles.stepPos} title="Chapter">
              {chapter}<span className={styles.stepOf}>/{count}</span>
            </span>
            <button
              className={styles.stepBtn}
              disabled={chapter >= count}
              onClick={() => go(chapter + 1)}
              title="Next chapter"
            >
              ›
            </button>
          </span>
        )}
      </div>
      <div className={styles.grid}>
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            className={`${styles.chip} ${chapter === n ? styles.active : ""}`}
            onClick={() => setChapter(n)}
            title={`Chapter ${n}`}
          >
            {n}
          </button>
        ))}
      </div>
    </aside>
  );
}
