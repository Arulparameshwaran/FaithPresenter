import styles from "./Sidebar.module.css";
import { useBibleBrowser } from "../bibleBrowser";

export default function Sidebar() {
  const { books, book, selectBook } = useBibleBrowser();

  const ot = books.filter((b) => b.testament === "OT");
  const nt = books.filter((b) => b.testament === "NT");

  const renderGroup = (title, list) => (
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
      {renderGroup("Old Testament", ot)}
      {renderGroup("New Testament", nt)}
    </nav>
  );
}
