import { useMemo, useState } from "react";
import styles from "./Sidebar.module.css";
import { useBibleBrowser } from "../bibleBrowser";

export default function Sidebar() {
  const { books, book, selectBook } = useBibleBrowser();
  const [query, setQuery] = useState("");

  const { ot, nt, total } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (b) =>
      !q ||
      b.name?.toLowerCase().includes(q) ||
      b.engName?.toLowerCase().includes(q) ||
      b.code?.toLowerCase().includes(q);
    const oldTestament = [];
    const newTestament = [];
    for (const b of books) {
      if (!hit(b)) continue;
      (b.testament === "OT" ? oldTestament : newTestament).push(b);
    }
    return { ot: oldTestament, nt: newTestament, total: oldTestament.length + newTestament.length };
  }, [books, query]);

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
          placeholder="Search books…"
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
