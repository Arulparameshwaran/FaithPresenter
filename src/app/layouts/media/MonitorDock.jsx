import { useEffect, useRef, useState } from "react";
import {
  mediaApi,
  programOnAir,
  COMP_LABELS,
  LIVE_COMPS,
  draftForLiveOutput,
  outputEnabled,
  streamMirrorsLocal,
} from "../../../shared/media";
import { localOutputStatus, streamOutputStatus } from "../../../shared/outputStatus";
import styles from "./MediaLayout.module.css";

/**
 * Transition picker — lives in the PREVIEW monitor's bottom bar since it
 * describes what the next TAKE will do. Rendered inside a .monitorBar.
 */
export function TransitionControls({ state }) {
  const api = mediaApi();
  const transition = state?.transition || { type: "cut", durationMs: 600 };
  return (
    <div className={styles.monitorControls}>
      <span className={styles.dockLabel} title="Transition used by TAKE and by the Verses/Lyrics program switch">
        Transition
      </span>
      <select
        className={styles.dockSelect}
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
      {transition.type !== "cut" && (
        <>
          <input
            type="range"
            min={100}
            max={3000}
            step={50}
            value={transition.durationMs}
            onChange={(e) => api?.setTransition({ durationMs: Number(e.target.value) })}
            style={{ width: 90 }}
          />
          <span className={styles.mono}>{transition.durationMs}ms</span>
        </>
      )}
    </div>
  );
}

/**
 * Small pill showing one output's status (ON AIR / STANDBY / CONNECTING…).
 * `status` is a {key,label,tone} object from shared/outputStatus.js.
 */
export function StatusChip({ status }) {
  if (!status) return null;
  return (
    <span className={styles.statusChip} data-tone={status.tone}>
      {status.label}
    </span>
  );
}

/**
 * Gear popover for the output bar — session-only output controls. Each
 * live output can be removed from the workspace for this session (its tab,
 * monitor and edit target disappear; the composition is kept), and
 * Stream Live can be switched between its own Stream Preview pipeline and
 * mirroring Local Live.
 */
function OutputsMenu({ state, open, onClose }) {
  const api = mediaApi();
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  const streamOn = outputEnabled(state, "streamLive");
  const mirror = streamMirrorsLocal(state);
  return (
    <div className={styles.outputMenu} ref={ref} role="menu" aria-label="Output settings">
      <div className={styles.outputMenuTitle}>Outputs — this session</div>
      {LIVE_COMPS.map((comp) => (
        <label key={comp} className={styles.chk}>
          <input
            type="checkbox"
            checked={outputEnabled(state, comp)}
            onChange={(e) => api?.setOutputEnabled(comp, e.target.checked)}
          />
          {COMP_LABELS[comp]}
        </label>
      ))}
      {streamOn && (
        <label className={styles.outputMenuRow} title="Mirror sends exactly what is on Local Live to the stream — one deck, one take">
          <span>Stream source</span>
          <select
            className={styles.dockSelect}
            value={mirror ? "local" : "own"}
            onChange={(e) => api?.setStreamSource(e.target.value)}
          >
            <option value="own">Independent (Stream Preview)</option>
            <option value="local">Mirror Local Live</option>
          </select>
        </label>
      )}
    </div>
  );
}

/**
 * Output selector above the live monitor: LOCAL LIVE | STREAM LIVE.
 * Choosing an output selects which live composition the monitor renders
 * and which composition the editor modifies. The "On screen" button cycles
 * the physical displays through the enabled outputs → SELECTED (the
 * output being edited) and shows the current routing. Outputs disabled
 * for the session (gear menu) are hidden. Take/Clear/program controls
 * live in the monitor's bottom bar (LiveDock).
 */
export function OutputSelector({ state, streamState, liveTarget, displayProgram, onToggleDisplay, onSelect }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className={styles.outputBar} role="tablist" aria-label="Live output">
      {LIVE_COMPS.filter((comp) => outputEnabled(state, comp)).map((comp) => {
        const status =
          comp === "streamLive"
            ? streamOutputStatus(streamState)
            : localOutputStatus(state, comp);
        const active = liveTarget === comp;
        const tone = comp === "streamLive" ? "stream" : "live";
        return (
          <div key={comp} className={styles.outputItem} data-tone={tone}>
            <button
              className={styles.outputTab}
              data-active={active || undefined}
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(comp)}
              title={`Edit ${COMP_LABELS[comp]} — does not change the projector output`}
            >
              <span className={styles.outputName}>{COMP_LABELS[comp]}</span>
              <StatusChip status={status} />
            </button>
          </div>
        );
      })}
      {(() => {
        const dp = displayProgram === "streamLive" || displayProgram === "selected"
          ? displayProgram
          : "localLive";
        const shown = dp === "selected" ? liveTarget : dp;
        const label =
          dp === "selected"
            ? `ON SCREEN · EDIT ${shown === "streamLive" ? "STREAM" : "LOCAL"}`
            : `ON SCREEN · ${shown === "streamLive" ? "STREAM LIVE" : "LOCAL LIVE"}`;
        return (
          <button
            className={styles.outputScreen}
            data-tone={shown === "streamLive" ? "stream" : "live"}
            data-edit={dp === "selected" || undefined}
            onClick={onToggleDisplay}
            title={
              dp === "selected"
                ? `Screens follow the output you're editing (${COMP_LABELS[shown]}) — click to cycle`
                : `Projector screens are showing ${COMP_LABELS[shown]} — click to cycle`
            }
          >
            {label}
          </button>
        );
      })()}
      <div className={styles.outputMenuWrap}>
        <button
          className={styles.outputGear}
          data-on={menuOpen || undefined}
          onClick={() => setMenuOpen((o) => !o)}
          title="Output settings — enable/disable outputs for this session, stream source"
          aria-label="Output settings"
        >
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
        <OutputsMenu state={state} open={menuOpen} onClose={() => setMenuOpen(false)} />
      </div>
    </div>
  );
}

/**
 * One live-output monitor bottom bar. Each program output owns its own
 * take/clear/program-source controls so local displays and the stream
 * capture never mutate each other.
 */
export function LiveDock({ comp, state }) {
  const api = mediaApi();
  const label = COMP_LABELS[comp] || String(comp || "Live");
  const onAir = programOnAir(state, comp);
  const hasLayers = !!(state?.[comp]?.layers || []).length;

  const toggleProgram = () => {
    if (!api) return;
    if (onAir) {
      api.setProgramActive(comp, false);
      return;
    }
    // First activation with an empty deck seeds it from that output's OWN
    // draft (preview -> localLive, streamPreview -> streamLive; in
    // stream-mirror mode streamLive shares the preview draft).
    const draft = draftForLiveOutput(state, comp);
    if (!hasLayers && (state?.[draft]?.layers || []).length) api.take(comp);
    api.setProgramActive(comp, true);
  };

  return (
    <div className={styles.monitorBar} onClick={(e) => e.stopPropagation()}>
      <div className={styles.monitorControls}>
        <span className={styles.spacer} />

        <button
          className={styles.btn}
          onClick={toggleProgram}
          title={`Switch ${label} between the media program and the bible program`}
        >
          {onAir ? "Verses" : "Media"}
        </button>
        <button
          className={styles.btn}
          onClick={() => api?.clearLive(comp)}
          title={`Blank ${label} without deleting its layers`}
        >
          Clear
        </button>
        <button
          className={styles.takeBtn}
          onClick={() => api?.take(comp)}
          title={`Copy Preview → ${label}`}
        >
          ● TAKE {label.toUpperCase()}
        </button>
      </div>
    </div>
  );
}
