import { useEffect, useState } from "react";
import {
  HOTKEY_ACTIONS,
  codeLabel,
  resetHotkeys,
  setHotkey,
  useHotkeys,
} from "./hotkeys";
import styles from "./MediaLayout.module.css";

/**
 * Modal for rebinding media hotkeys. Click a key button, then press the new
 * key — Esc cancels, Del clears the binding.
 */
export default function HotkeyEditor({ open, onClose }) {
  const hotkeys = useHotkeys();
  const [capture, setCapture] = useState(null); // action id being recorded
  const close = () => {
    setCapture(null);
    onClose();
  };

  useEffect(() => {
    if (!open || !capture) return;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.code === "Escape") {
        setCapture(null);
        return;
      }
      if (e.code === "Delete" || e.code === "Backspace") {
        setHotkey(capture, "");
        setCapture(null);
        return;
      }
      // Ignore pure modifier presses
      if (/^(Shift|Control|Alt|Meta)/.test(e.code)) return;
      setHotkey(capture, e.code);
      setCapture(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, capture]);

  // Escape closes the whole modal when no key is being captured (while
  // capturing, the listener above uses Esc to cancel the capture instead).
  useEffect(() => {
    if (!open || capture) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, capture, onClose]);

  if (!open) return null;

  // warn about duplicate bindings (first action wins at runtime)
  const seen = new Map();
  for (const a of HOTKEY_ACTIONS) {
    const c = hotkeys[a.id];
    if (c) seen.set(c, [...(seen.get(c) || []), a.id]);
  }

  return (
    <div className={styles.keysOverlay} onClick={close}>
      <div className={styles.keysPanel} onClick={(e) => e.stopPropagation()}>
        <div className={styles.keysHead}>
          <span>Keyboard shortcuts</span>
          <button className={styles.miniBtn} onClick={resetHotkeys}>Reset</button>
          <button className={styles.miniBtn} onClick={close}>✕</button>
        </div>
        <div className={styles.keysBody}>
          {HOTKEY_ACTIONS.map((a) => {
            const bound = hotkeys[a.id];
            const dup = bound && (seen.get(bound) || []).length > 1;
            return (
              <div key={a.id} className={styles.keysRow}>
                <span className={styles.keysLabel}>{a.label}</span>
                <button
                  className={`${styles.keyBtn} ${capture === a.id ? styles.keyBtnCapturing : ""} ${dup ? styles.keyBtnDup : ""}`}
                  title={dup ? "This key is also bound to another action" : "Click, then press a key"}
                  onClick={() => setCapture(capture === a.id ? null : a.id)}
                >
                  {capture === a.id ? "press key…" : codeLabel(bound)}
                </button>
              </div>
            );
          })}
        </div>
        <div className={styles.keysFoot}>
          Arrow keys always nudge the selected shot (Shift = ×10). Click a
          layer's title area or its ⏻ button to remove/restore it on screen;
          clicking one of its shots brings it back.
        </div>
      </div>
    </div>
  );
}
