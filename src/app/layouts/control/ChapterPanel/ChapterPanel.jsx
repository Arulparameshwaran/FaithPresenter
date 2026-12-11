import styles from "./ChapterPanel.module.css";
import { useBibleBrowser } from "../bibleBrowser";

export default function ChapterPanel() {
  const { books, book, chapter, setChapter, bookName } = useBibleBrowser();
  const meta = books.find((b) => b.code === book);
  const count = meta?.chapters ?? 0;

  return (
    <aside className={styles.chapterpanel}>
      <div className={styles.heading}>{bookName || "Chapters"}</div>
      <div className={styles.grid}>
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            className={`${styles.chip} ${chapter === n ? styles.active : ""}`}
            onClick={() => setChapter(n)}
          >
            {n}
          </button>
        ))}
      </div>
    </aside>
  );
}
