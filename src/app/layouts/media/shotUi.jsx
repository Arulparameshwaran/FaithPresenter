import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { mediaApi } from "../../../shared/media";
import { sectionOpen, persistSectionOpen, fmt } from "./shotConsts";
import styles from "./MediaLayout.module.css";

/**
 * Store-bound text field. The value round-trips through IPC
 * (onPatch → media:updateShot → media:state), and when React writes the
 * echoed value back to the DOM node the caret jumps to the end. Capture the
 * caret on each edit and restore it once the updated prop lands.
 * Ctrl+Z undoes the last edit burst (keystrokes within ~800ms count as one).
 * Pass resetKey (e.g. shot.id) so history clears when the field's subject
 * changes.
 */
export function CaretField({ as: Tag = "input", value, onCommit, resetKey, ...rest }) {
  const ref = useRef(null);
  const caret = useRef(null);
  const undoStack = useRef([]);
  const lastValue = useRef(value);
  const lastEdit = useRef(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && caret.current) {
      const [s, e] = caret.current;
      caret.current = null;
      el.setSelectionRange?.(Math.min(s, el.value.length), Math.min(e, el.value.length));
    }
  }, [value]);

  // External value changes (shot switch, import, preset) resync the baseline.
  useEffect(() => {
    lastValue.current = value;
  }, [value]);

  useEffect(() => {
    undoStack.current = [];
    lastEdit.current = 0;
  }, [resetKey]);

  const handleChange = (e) => {
    const v = e.target.value;
    if (v !== lastValue.current) {
      const now = Date.now();
      // One undo entry per typing burst, not per keystroke.
      if (now - lastEdit.current > 800) {
        undoStack.current.push({
          value: lastValue.current,
          caret: caret.current ? [...caret.current] : null,
        });
        if (undoStack.current.length > 100) undoStack.current.shift();
      }
      lastEdit.current = now;
      lastValue.current = v;
      caret.current = [e.target.selectionStart, e.target.selectionEnd];
      onCommit(v);
    }
  };

  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
      const prev = undoStack.current.pop();
      if (!prev) return;
      e.preventDefault();
      lastValue.current = prev.value;
      caret.current = prev.caret;
      onCommit(prev.value);
    }
  };

  return (
    <Tag
      ref={ref}
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      {...rest}
    />
  );
}

export function Section({ title, children, defaultOpen }) {
  const [open, setOpen] = useState(() =>
    sectionOpen[title] !== undefined
      ? sectionOpen[title] !== false
      : defaultOpen !== false
  );
  const toggle = () => {
    const next = !open;
    sectionOpen[title] = next;
    setOpen(next);
    persistSectionOpen();
  };
  return (
    <div className={styles.propSection}>
      <button type="button" className={styles.propSectionHead} onClick={toggle}>
        <span className={styles.propSectionTitle}>{title}</span>
        <span className={styles.propSectionChevron}>{open ? "▾" : "▸"}</span>
      </button>
      {open && <div className={styles.propSectionBody}>{children}</div>}
    </div>
  );
}

export function Row({ label, children }) {
  return (
    <label className={styles.propRow}>
      <span>{label}</span>
      <div className={styles.propControls}>{children}</div>
    </label>
  );
}

/**
 * Slider + synced numeric input. `factor` scales the typed value vs the
 * stored one (factor 100 = the box shows/edits percents of a 0..1 value).
 */
export function SliderRow({ label, value, min, max, step = 0.01, unit = "", factor = 1, onChange }) {
  const numMin = min * factor;
  const numMax = max * factor;
  const shown = +(value * factor).toFixed(2);
  const commit = (raw) => {
    const v = Math.max(numMin, Math.min(numMax, Number(raw)));
    if (Number.isFinite(v)) onChange(v / factor);
  };
  return (
    <Row label={label}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ flex: 1 }}
      />
      <input
        className={styles.numInput}
        type="number"
        min={numMin}
        max={numMax}
        step={step * factor}
        value={shown}
        onChange={(e) => commit(e.target.value)}
      />
      {unit ? <span className={styles.mono}>{unit}</span> : null}
    </Row>
  );
}

/**
 * Media transport card (video/audio shots): play/pause, scrub bar with
 * time/total, speed, Loop, In/Out points and End behaviour. Volume and mute
 * live on the Audio tab, not here.
 */
export function Transport({ shot, onPatch, canPlay = true }) {
  const pb = shot.playback || {};
  const dur = pb.duration || 0;
  const max = dur > 0 ? dur : 100;
  return (
    <div className={styles.transportCard}>
      <div className={styles.transportRow}>
        {canPlay && (
          <button
            className={styles.btn}
            onClick={() => onPatch({ playback: { playing: !pb.playing } })}
            title={pb.playing ? "Pause" : "Play"}
          >
            {pb.playing ? "❚❚" : "▶"}
          </button>
        )}
        <input
          type="range"
          min={0}
          max={max}
          step={0.1}
          value={Math.min(pb.time || 0, max)}
          onChange={(e) => onPatch({ playback: { time: Number(e.target.value) } })}
          aria-label="Playback position"
        />
        <span className={styles.time}>
          {fmt(pb.time)} / {fmt(dur)}
        </span>
      </div>
      <div className={styles.transportRow}>
        <label className={styles.chk} title="Playback speed">
          Speed
          <select
            value={shot.playbackRate ?? 1}
            onChange={(e) => onPatch({ playbackRate: Number(e.target.value) })}
          >
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>
        </label>
        <label className={styles.chk} title="Loop playback">
          <input
            type="checkbox"
            checked={!!pb.loop}
            onChange={(e) => onPatch({ playback: { loop: e.target.checked } })}
          />
          Loop
        </label>
        <label className={styles.chk} title="In point — playback starts here (seconds)">
          In
          <input
            className={styles.numInput}
            type="number"
            min={0}
            step={0.1}
            value={pb.in ?? 0}
            onChange={(e) =>
              onPatch({ playback: { in: Math.max(0, Number(e.target.value) || 0) } })
            }
          />
        </label>
        <label className={styles.chk} title="Out point — playback stops/loops here (0 = end of file)">
          Out
          <input
            className={styles.numInput}
            type="number"
            min={0}
            step={0.1}
            value={pb.out ?? 0}
            onChange={(e) =>
              onPatch({ playback: { out: Math.max(0, Number(e.target.value) || 0) } })
            }
          />
        </label>
        <label className={styles.chk} title="What happens when the clip reaches its out point">
          End
          <select
            value={shot.onEnd || "hold"}
            onChange={(e) => onPatch({ onEnd: e.target.value })}
          >
            <option value="hold">Hold</option>
            <option value="loop">Loop</option>
            <option value="remove">Remove</option>
          </select>
        </label>
      </div>
    </div>
  );
}

/** Slide navigation for ppt shots — count comes from the main process. */
export function PptSlideNav({ shot, onPatch }) {
  const path = shot.media?.path;
  const [info, setInfo] = useState({ path: null, count: 0 });
  useEffect(() => {
    if (!path) return;
    let dead = false;
    mediaApi()
      ?.pptSlides?.(path)
      .then((n) => {
        if (!dead) setInfo({ path, count: n || 0 });
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [path]);
  const count = info.path === path ? info.count : 0;
  const idx = shot.slideIndex ?? 0;
  const last = Math.max(0, count - 1);
  return (
    <Section title="Slides">
      <Row label="Slide">
        <button
          className={styles.btn}
          disabled={idx <= 0}
          onClick={() => onPatch({ slideIndex: Math.max(0, idx - 1) })}
        >
          ‹ Prev
        </button>
        <span className={styles.mono}>{count ? `${idx + 1} / ${count}` : `${idx + 1}`}</span>
        <button
          className={styles.btn}
          disabled={count > 0 && idx >= last}
          onClick={() => onPatch({ slideIndex: idx + 1 })}
        >
          Next ›
        </button>
      </Row>
      {count > 1 && (
        <SliderRow
          label="Jump to"
          value={Math.min(idx, last)}
          min={0}
          max={last}
          step={1}
          onChange={(v) => onPatch({ slideIndex: v })}
        />
      )}
      {!count && path && (
        <div className={styles.hint}>Counting slides… (only .pptx/.pptm supported)</div>
      )}
    </Section>
  );
}
