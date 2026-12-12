import { useEffect, useRef, useState } from "react";
import { mediaApi } from "../../../shared/media";
import { setEQ, setReverb } from "./audioBus";
import { codeLabel } from "./hotkeys";
import styles from "./MediaLayout.module.css";

const FX_KEY = "faithPresenter.audioFx";
const FX_DEFAULTS = { bass: 0, mid: 0, treble: 0, reverb: 0 };

function loadFx() {
  try {
    return { ...FX_DEFAULTS, ...(JSON.parse(localStorage.getItem(FX_KEY)) || {}) };
  } catch {
    return { ...FX_DEFAULTS };
  }
}

function FxSlider({ label, value, min, max, step, unit, onChange }) {
  return (
    <label className={styles.fxRow}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <input
        className={styles.numInput}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const v = Math.max(min, Math.min(max, Number(e.target.value) || 0));
          onChange(v);
        }}
      />
      {unit ? <span className={styles.mono}>{unit}</span> : null}
    </label>
  );
}

export default function MediaToolbar({ state, editing, onEditing, onTake, onOpenKeys, hotkeys }) {
  const api = mediaApi();
  const transition = state?.transition || { type: "cut", durationMs: 600 };

  // Program output: media LIVE on air = "Lyrics", otherwise bible = "Verses".
  const mediaOn = !!(
    state?.programActive &&
    (state.live?.layers || []).some((l) => l.visible !== false)
  );
  const showLyrics = () => {
    if (!api) return;
    const liveEmpty = !(state?.live?.layers || []).length;
    if (liveEmpty && (state?.preview?.layers || []).length) api.take();
    api.setProgramActive(true);
  };
  const [fx, setFx] = useState(loadFx);
  const [fxOpen, setFxOpen] = useState(false);
  const fxRef = useRef(null);

  // Apply + persist program FX (EQ + reverb on the LIVE bus).
  useEffect(() => {
    setEQ(fx);
    setReverb(fx.reverb);
    try {
      localStorage.setItem(FX_KEY, JSON.stringify(fx));
    } catch {
      /* storage blocked */
    }
  }, [fx]);

  // Close the FX popover on outside click.
  useEffect(() => {
    if (!fxOpen) return;
    const onDown = (e) => {
      if (fxRef.current && !fxRef.current.contains(e.target)) setFxOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [fxOpen]);

  return (
    <header className={styles.toolbar}>
      <div className={styles.seg}>
        <button
          className={`${styles.segBtn} ${editing === "preview" ? styles.segActive : ""}`}
          onClick={() => onEditing("preview")}
        >
          Preview
        </button>
        <button
          className={`${styles.segBtn} ${editing === "live" ? styles.segActive : ""}`}
          onClick={() => onEditing("live")}
        >
          Live
        </button>
      </div>

      <div className={styles.spacer} />

      <label className={styles.transLabel} title="Transition used by TAKE and by the Verses/Lyrics program switch">
        Transition
        <select
          value={transition.type}
          onChange={(e) => api?.setTransition({ type: e.target.value })}
        >
          <option value="cut">Cut</option>
          <option value="fade">Fade</option>
          <optgroup label="Slide">
            <option value="slide-left">Slide Left</option>
            <option value="slide-right">Slide Right</option>
            <option value="slide-up">Slide Up</option>
            <option value="slide-down">Slide Down</option>
          </optgroup>
          <optgroup label="Wipe">
            <option value="wipe-left">Wipe Left</option>
            <option value="wipe-right">Wipe Right</option>
            <option value="wipe-up">Wipe Up</option>
            <option value="wipe-down">Wipe Down</option>
          </optgroup>
        </select>
      </label>
      {transition.type !== "cut" && (
        <label className={styles.transLabel}>
          <input
            type="range"
            min={100}
            max={3000}
            step={50}
            value={transition.durationMs}
            onChange={(e) => api?.setTransition({ durationMs: Number(e.target.value) })}
            style={{ width: 90 }}
          />
          {transition.durationMs}ms
        </label>
      )}

      <div className={styles.fxWrap} ref={fxRef}>
        <button
          className={`${styles.btn} ${fxOpen ? styles.btnOn : ""}`}
          onClick={() => setFxOpen((v) => !v)}
          title="Program audio effects (LIVE bus): EQ + reverb"
        >
          FX
        </button>
        {fxOpen && (
          <div className={styles.fxPanel}>
            <div className={styles.fxTitle}>Program FX — LIVE only</div>
            <FxSlider label="Bass" value={fx.bass} min={-12} max={12} step={0.5} unit="dB"
              onChange={(v) => setFx({ ...fx, bass: v })} />
            <FxSlider label="Mid" value={fx.mid} min={-12} max={12} step={0.5} unit="dB"
              onChange={(v) => setFx({ ...fx, mid: v })} />
            <FxSlider label="Treble" value={fx.treble} min={-12} max={12} step={0.5} unit="dB"
              onChange={(v) => setFx({ ...fx, treble: v })} />
            <FxSlider label="Reverb" value={fx.reverb * 100} min={0} max={100} step={1} unit="%"
              onChange={(v) => setFx({ ...fx, reverb: v / 100 })} />
            <button
              className={styles.btn}
              onClick={() => setFx({ ...FX_DEFAULTS })}
            >
              Reset FX
            </button>
          </div>
        )}
      </div>

      <button className={styles.takeBtn} onClick={onTake} title={`Copy Preview → Live (${codeLabel(hotkeys?.take)})`}>
        ● TAKE LIVE
      </button>
      <button className={styles.btn} onClick={() => api?.clearLive()}>
        Clear Live
      </button>
      <button className={styles.btn} onClick={onOpenKeys} title="Rebind keyboard shortcuts">
        ⌨ Keys
      </button>

      <div className={styles.seg} title="What the screens show">
        <button
          className={`${styles.segBtn} ${!mediaOn ? styles.segActive : ""}`}
          onClick={() => api?.setProgramActive(false)}
        >
          Verses
        </button>
        <button
          className={`${styles.segBtn} ${mediaOn ? styles.segActive : ""}`}
          onClick={showLyrics}
        >
          Lyrics
        </button>
      </div>

      <button
        className={`${styles.btn} ${state?.windows?.preview ? styles.btnOn : ""}`}
        onClick={() => (state?.windows?.preview ? api?.closePreview() : api?.openPreview())}
      >
        Preview ↗
      </button>
      <button
        className={`${styles.btn} ${state?.windows?.live ? styles.btnOn : ""}`}
        onClick={() => (state?.windows?.live ? api?.closeLive() : api?.openLive())}
      >
        Live ↗
      </button>
      <button className={styles.btn} onClick={() => api?.fullscreenLive()} title="Fullscreen the Live window">
        ⛶
      </button>
    </header>
  );
}
