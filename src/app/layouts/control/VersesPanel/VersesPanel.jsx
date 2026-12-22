import { useMemo, useState } from "react";
import styles from "./VersesPanel.module.css";
import { useBibleBrowser } from "../bibleBrowser";
import { usePresenterState } from "../../../../shared/presenter";
import { prepareField, prepareQuery, scoreField } from "../../../../shared/tamil";

export default function VersesPanel() {
  const { verses, chapterLoading, error, showVerse, translation, book, chapter, bookName } = useBibleBrowser();
  const state = usePresenterState();
  const slide = state?.slide;
  const [query, setQuery] = useState("");

  const isActive = (v) =>
    slide?.type === "verse" &&
    slide.translationId === translation.id &&
    slide.bookCode === book &&
    slide.chapter === chapter &&
    slide.verse === v.verse;

  // Fold verse text once per loaded chapter; keystrokes only re-score.
  const preparedVerses = useMemo(
    () => verses.map((v) => ({ v, field: prepareField(v.text || "") })),
    [verses]
  );

  const filtered = useMemo(() => {
    const prepared = prepareQuery(query);
    if (!prepared.q) return verses;
    // Same forgiving phonetic matcher as song search: Tamil or Tanglish,
    // spelling variants, word order, vowel-blind fallback and small typos.
    return preparedVerses
      .filter(
        ({ v, field }) =>
          String(v.verse).includes(prepared.raw) || scoreField(field, prepared) > 0
      )
      .map(({ v }) => v);
  }, [preparedVerses, verses, query]);

  // Clear the filter when the chapter changes so stale results never linger.
  // (React "adjust state during render" pattern — no extra effect/pass.)
  const chapterKey = `${book}/${chapter}`;
  const [lastKey, setLastKey] = useState(chapterKey);
  if (lastKey !== chapterKey) {
    setLastKey(chapterKey);
    setQuery("");
  }

  return (
    <section className={styles.versespanel}>
      <div className={styles.panelHead}>
        <input
          className={styles.search}
          type="text"
          placeholder="Filter verses — Tamil or Tanglish…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
          aria-label="Filter verses"
        />
        <span className={styles.count} title="Verses shown / total">
          {filtered.length}/{verses.length}
        </span>
      </div>
      {error && <div className={styles.error}>{error}</div>}
      {chapterLoading && <div className={styles.notice}>Loading…</div>}
      {!chapterLoading && !error && verses.length === 0 && (
        <div className={styles.notice}>No verses loaded</div>
      )}
      {!chapterLoading && !error && verses.length > 0 && filtered.length === 0 && (
        <div className={styles.notice}>No verses match “{query}”</div>
      )}
      {filtered.map((v) => (
        <button
          key={v.verse}
          className={`${styles.verse} ${isActive(v) ? styles.active : ""}`}
          onClick={() => showVerse(v)}
          title={`Show ${bookName || book} ${chapter}:${v.verse} on display`}
        >
          <span className={styles.num}>{v.verse}</span>
          <span className={styles.text}>{v.text}</span>
        </button>
      ))}
    </section>
  );
}
