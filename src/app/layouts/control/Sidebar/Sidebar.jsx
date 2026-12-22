import { useMemo, useState } from "react";
import styles from "./Sidebar.module.css";
import { useBibleBrowser } from "../bibleBrowser";
import { prepareField, prepareQuery, scoreField } from "../../../../shared/tamil";

export default function Sidebar() {
  const { books, book, selectBook } = useBibleBrowser();
  const [query, setQuery] = useState("");

  // Fold each book's Tamil name, English name and code once per book list.
  const preparedBooks = useMemo(
    () =>
      books.map((b) => ({
        b,
        fields: [b.name, b.engName, b.code].filter(Boolean).map(prepareField),
      })),
    [books]
  );

  const { ot, nt, total } = useMemo(() => {
    const prepared = prepareQuery(query);
    const oldTestament = [];
    const newTestament = [];
    for (const { b, fields } of preparedBooks) {
      // Tanglish, native Tamil, English names/codes, spelling variants & typos.
      if (prepared.q && !fields.some((f) => scoreField(f, prepared) > 0)) continue;
      (b.testament === "OT" ? oldTestament : newTestament).push(b);
    }
    return { ot: oldTestament, nt: newTestament, total: oldTestament.length + newTestament.length };
  }, [preparedBooks, query]);

  const renderGroup = (title, list) =>
    list.length > 0 && (
      <div className={styles.group}>
        <div className={styles.groupTitle}>{title}</div>
        {list.map((b) => (
          <button
            key={b.code}
            className={`${styles.book} ${book === b.code ? styles.active : ""}`}
            onClick={() => selectBook(b.code)}
            title={b.engName}
          >
            {b.name}
          </button>
        ))}
      </div>
    );

  return (
    <nav className={styles.sidebar}>
      <div className={styles.searchWrap}>
        <input
          className={styles.search}
          type="text"
          placeholder="Search books — Tamil/Tanglish…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
        />
        {query && (
          <button
            className={styles.searchClear}
            onClick={() => setQuery("")}
            title="Clear search"
            aria-label="Clear book search"
          >
            ×
          </button>
        )}
      </div>
      {total === 0 ? (
        <div className={styles.empty}>No books match “{query}”</div>
      ) : (
        <>
          {renderGroup("Old Testament", ot)}
          {renderGroup("New Testament", nt)}
        </>
      )}
    </nav>
  );
}
