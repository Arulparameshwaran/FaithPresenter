import styles from "./Toolbar.module.css";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import AppMenu from "../AppMenu.jsx";
import logoMark from "../../../../assets/logo-mark.png";
import { usePresenterState } from "../../../../shared/presenter";
import { useMediaState, mediaApi, programOnAir } from "../../../../shared/media";
import { useStreamState } from "../../../../shared/stream";
import { streamOutputStatus } from "../../../../shared/outputStatus";
import { useHotkeys, codeLabel } from "../../media/hotkeys";
import RecordingPopover from "./RecordingPopover.jsx";

function formatElapsed(milliseconds = 0) {
  const total = Math.floor(milliseconds / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function Icon({ d, size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICON_BOOK = "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z";
const ICON_MEDIA = "M2 4h20v12H2zM7 20h10M12 16v4M9 8l4 2-4 2z";
const ICON_SETTINGS = "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
const ICON_STREAM = "M2 20h.01M7 20v-4M12 20v-8M17 20V8M22 4v16";
const ICON_RECORD = "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42";

/**
 * App-level top navigation — a single compact header shared by every
 * workspace: brand, application menus, workspace tabs, program status and
 * the global Settings / Stream panels. Workspace-specific actions live in
 * each workspace's own contextual bar (VersesBar) or the media toolbar.
 * `panel`/`onPanel` are owned by ControlLayout so the T hotkey can cycle
 * panels and every surface stays in sync.
 */
export default function Toolbar({ workspace = "verses", onWorkspace, panel, onPanel, onCyclePanel }) {
  const [recordingOpen, setRecordingOpen] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState(null);
  const state = usePresenterState();
  const media = useMediaState();
  const stream = useStreamState();
  const hk = useHotkeys();

  // What is on the local screens right now: media program, bible slide, or
  // standby. The stream output has its own independent program state.
  const mediaOn = programOnAir(media, "localLive");
  const onAir = mediaOn ? "Lyrics" : state?.live ? "Verses" : null;

  const streamStatus = streamOutputStatus(stream);
  const streamBadge = streamStatus.tone === "idle" ? null : streamStatus.tone;

  // Single LOCAL program switch: the ON AIR pill shows what is on the local
  // screens (Lyrics / Verses / Standby) and clicking it toggles localLive
  // between media and bible. streamLive is controlled from the media editor.
  const api = mediaApi();
  const toggleProgram = () => {
    if (!api) return;
    if (mediaOn) {
      api.setProgramActive("localLive", false);
    } else {
      const liveEmpty = !(media?.localLive?.layers || []).length;
      if (liveEmpty && (media?.preview?.layers || []).length) api.take("localLive");
      api.setProgramActive("localLive", true);
    }
  };

  const progKey = codeLabel(hk.programToggle);
  const wsKey = codeLabel(hk.workspaceToggle);

  useEffect(() => {
    const api = window.recordingApi;
    if (!api) return undefined;
    let alive = true;
    let receivedStatus = false;
    const unsubscribe = api.onStatus((next) => {
      receivedStatus = true;
      if (alive) setRecordingStatus(next);
    });
    api.getSources()
      .then((result) => {
        if (alive && !receivedStatus) setRecordingStatus(result.status);
      })
      .catch(() => {});
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  const recordingActive = ["recording", "paused"].includes(recordingStatus?.state);
  const recordingSource = recordingStatus?.source === "display"
    ? "Display"
    : recordingStatus?.source === "streamLive"
      ? "Stream Live"
      : "Local Live";
  const recordingFormat = recordingStatus?.mode === "audioOnly"
    ? "MP3"
    : (recordingStatus?.settings?.container || "MKV").toUpperCase();

  const toggleRecording = () => setRecordingOpen((open) => !open);

  return (
    <header className={styles.toolbar}>
      <div className={styles.brand} title="FaithPresenter">
        <span className={styles.brandMark}>
          <img src={logoMark} alt="FaithPresenter logo" draggable={false} />
        </span>
        <span className={styles.brandText}>
          <span className={styles.brandName}>FaithPresenter</span>
          <span className={styles.brandSub}>Worship &amp; Bible</span>
        </span>
      </div>

      <AppMenu
        workspace={workspace}
        onWorkspace={onWorkspace}
        onPanel={onPanel}
        onCyclePanel={onCyclePanel}
      />

      <span className={styles.divider} />

      <nav className={styles.workspaceTabs} aria-label="Workspace">
        <button
          className={`${styles.wsTab} ${workspace === "verses" ? styles.wsTabActive : ""}`}
          onClick={() => onWorkspace?.("verses")}
          title={`Switch to Verses workspace (${wsKey})`}
          aria-current={workspace === "verses" ? "page" : undefined}
        >
          <Icon d={ICON_BOOK} size={14} />
          <span>Verses</span>
        </button>
        <button
          className={`${styles.wsTab} ${workspace === "lyrics" ? styles.wsTabActive : ""}`}
          onClick={() => onWorkspace?.("lyrics")}
          title={`Switch to Lyrics / Media workspace (${wsKey})`}
          aria-current={workspace === "lyrics" ? "page" : undefined}
        >
          <Icon d={ICON_MEDIA} size={14} />
          <span>Lyrics / Media</span>
        </button>
      </nav>

      <div className={styles.spacer} />

      <button
        className={styles.onAir}
        data-onair={!!onAir}
        onClick={toggleProgram}
        title={
          onAir
            ? `Screens are showing ${onAir} — click to switch program (${progKey})`
            : `Nothing on the screens — click to take Lyrics live (${progKey})`
        }
      >
        <span className={styles.onAirDot} />
        <span className={styles.onAirText}>{onAir ? "ON AIR" : "STANDBY"}</span>
        {onAir && <span className={styles.onAirSource}>{onAir}</span>}
      </button>

      <span className={styles.divider} />

      <div className={styles.navActions}>
        <button
          className={`${styles.navBtn} ${panel === "settings" ? styles.navBtnActive : ""}`}
          onClick={() => onPanel?.("settings")}
          title="Display settings"
          aria-pressed={panel === "settings"}
        >
          <Icon d={ICON_SETTINGS} />
          <span>Settings</span>
        </button>
        {recordingActive && (
          <button
            type="button"
            className={styles.recordIndicator}
            data-recording-trigger
            data-paused={recordingStatus.state === "paused"}
            onClick={() => setRecordingOpen(true)}
            title={`${recordingStatus.state === "paused" ? "Recording paused" : "Recording"} · ${recordingSource} · ${recordingFormat}`}
            aria-label={`${recordingStatus.state === "paused" ? "Recording paused" : "Recording"} ${formatElapsed(recordingStatus.elapsedMs)} from ${recordingSource} as ${recordingFormat}. Open recording controls.`}
          >
            <span className={styles.recordIndicatorDot} aria-hidden="true" />
            <strong>REC</strong>
            <time>{formatElapsed(recordingStatus.elapsedMs)}</time>
            <span className={styles.recordIndicatorDetails}>{recordingSource} · {recordingFormat}</span>
          </button>
        )}
        <button
          className={`${styles.navBtn} ${panel === "stream" ? styles.navBtnActive : ""}`}
          onClick={() => onPanel?.("stream")}
          title={`YouTube Live streaming — ${streamStatus.label.toLowerCase()}`}
          aria-pressed={panel === "stream"}
        >
          <Icon d={ICON_STREAM} />
          <span>Stream</span>
          {streamBadge && (
            <span className={styles.streamDot} data-tone={streamBadge} aria-hidden="true" />
          )}
        </button>
        <button
          className={styles.navBtn}
          onClick={toggleRecording}
          data-recording-trigger
          title="Recording controls"
          aria-expanded={recordingOpen}
          aria-label="Recording controls"
        >
          <Icon d={ICON_RECORD} />
          <span>Record</span>
        </button>
      </div>
      {recordingOpen && createPortal(
        <RecordingPopover onClose={() => setRecordingOpen(false)} />,
        document.body,
      )}
    </header>
  );
}
