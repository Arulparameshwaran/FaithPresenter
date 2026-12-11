import styles from "./StatusBar.module.css";
import { useBibleBrowser } from "../bibleBrowser";
import { usePresenterState } from "../../../../shared/presenter";

export default function StatusBar() {
  const { bookName, chapter, translation, error } = useBibleBrowser();
  const state = usePresenterState();
  const slide = state?.slide;

  const location = bookName ? `${bookName} ${chapter}` : "—";
  const nowShowing = slide?.type === "verse" ? slide.reference : "";

  return (
    <footer className={styles.statusbar}>
      <span>{translation.name}</span>
      <span className={styles.sep}>|</span>
      <span>{location}</span>
      {error && (
        <>
          <span className={styles.sep}>|</span>
          <span className={styles.error}>{error}</span>
        </>
      )}
      <span className={styles.spacer} />
      {nowShowing && <span className={styles.nowShowing}>Showing: {nowShowing}</span>}
    </footer>
  );
}
