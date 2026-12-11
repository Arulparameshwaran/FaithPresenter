import { useState } from "react";
import styles from "./Toolbar.module.css";
import { useBibleBrowser } from "../bibleBrowser";
import { usePresenterState } from "../../../../shared/presenter";
import SettingsPanel from "../SettingsPanel/SettingsPanel.jsx";
import HistoryPanel from "../HistoryPanel/HistoryPanel.jsx";
import TextPanel from "../TextPanel/TextPanel.jsx";

export default function Toolbar() {
  const { translations, translationId, setTranslationId } = useBibleBrowser();
  const state = usePresenterState();
  // Only one side panel at a time — they all occupy the same fixed slot
  const [panel, setPanel] = useState("history");

  const toggle = (name) => setPanel((p) => (p === name ? null : name));

  return (
    <>
      <header className={styles.toolbar}>
        <span className={styles.title}>FaithPresenter</span>
        <select
          className={styles.select}
          value={translationId}
          onChange={(e) => setTranslationId(e.target.value)}
        >
          {translations.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <div className={styles.spacer} />
        <span className={styles.live} data-live={!!state?.live}>
          {state?.live ? "● LIVE" : "○ Standby"}
        </span>
        <button className={styles.button} onClick={() => window.presenter?.clearScreen()}>
          Clear
        </button>
        <button
          className={`${styles.button} ${panel === "history" ? styles.active : ""}`}
          onClick={() => toggle("history")}
        >
          History
        </button>
        <button
          className={`${styles.button} ${panel === "text" ? styles.active : ""}`}
          onClick={() => toggle("text")}
        >
          Text
        </button>
        <button
          className={`${styles.button} ${panel === "settings" ? styles.active : ""}`}
          onClick={() => toggle("settings")}
        >
          Edit
        </button>
      </header>
      {panel === "settings" && <SettingsPanel onClose={() => setPanel(null)} />}
      {panel === "text" && <TextPanel onClose={() => setPanel(null)} />}
      {panel === "history" && <HistoryPanel onClose={() => setPanel(null)} />}
    </>
  );
}
