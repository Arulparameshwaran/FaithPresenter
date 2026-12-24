import { useState } from "react";
import styles from "../SettingsPanel/SettingsPanel.module.css";

export default function TextPanel({ onClose }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  const show = () => {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!title.trim() && lines.length === 0) return;
    window.presenter?.showText({
      type: "text",
      title: title.trim() || undefined,
      lines,
    });
  };

  return (
    <aside className={styles.panel} data-fp-panel>
      <div className={styles.header}>
        <span>Custom Text</span>
        <button className={styles.close} onClick={onClose}>✕</button>
      </div>

      <div className={styles.scrollBody}>
      <div className={styles.section}>
        <label className={styles.row}>
          <span>Title</span>
          <input
            className={styles.textInput}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Optional title"
          />
        </label>
        <label className={styles.row} style={{ alignItems: "flex-start" }}>
          <span>Text</span>
          <textarea
            className={styles.textArea}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"One line per row\nShown with the display font settings"}
            rows={8}
          />
        </label>
      </div>

      <button className={styles.button} onClick={show} disabled={!title.trim() && !text.trim()}>
        Show on display
      </button>
      <div className={styles.hint}>
        Each line becomes a row on the display. Uses the font, size, weight and colors from Display Settings.
      </div>
      </div>
    </aside>
  );
}
