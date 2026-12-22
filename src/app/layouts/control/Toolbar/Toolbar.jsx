import styles from "./Toolbar.module.css";
import { usePresenterState } from "../../../../shared/presenter";
import { useMediaState, mediaApi, programOnAir } from "../../../../shared/media";

function Icon({ d, size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICON_SETTINGS = "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
const ICON_STREAM = "M2 20h.01M7 20v-4M12 20v-8M17 20V8M22 4v16";

/**
 * App-level top navigation — the bar every section shares.
 * Workspace tabs switch the editor below; section-specific buttons live in
 * each workspace's own contextual bar (VersesBar) or monitor footers.
 * `panel`/`onPanel` are owned by ControlLayout so the T hotkey can cycle
 * panels and both bars stay in sync.
 */
export default function Toolbar({ workspace = "verses", onWorkspace, panel, onPanel }) {
  const state = usePresenterState();
  const media = useMediaState();

  // What is on the local screens right now: media program, bible slide, or
  // standby. The stream output has its own independent program state.
  const mediaOn = programOnAir(media, "localLive");
  const onAir = mediaOn ? "Lyrics" : state?.live ? "Verses" : null;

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

  return (
    <header className={styles.toolbar}>
      <div className={styles.brand} title="FaithPresenter">
        <span className={styles.brandMark} />
        <span className={styles.brandName}>FaithPresenter</span>
      </div>

      <nav className={styles.workspaceTabs} title="Editor workspace (T switches, L switches program, Y cycles panels)">
        <button
          className={`${styles.wsTab} ${workspace === "verses" ? styles.wsTabActive : ""}`}
          onClick={() => onWorkspace?.("verses")}
        >
          Verses
        </button>
        <button
          className={`${styles.wsTab} ${workspace === "lyrics" ? styles.wsTabActive : ""}`}
          onClick={() => onWorkspace?.("lyrics")}
        >
          Lyrics / Media
        </button>
      </nav>

      <div className={styles.spacer} />

      <button
        className={styles.onAir}
        data-onair={!!onAir}
        onClick={toggleProgram}
        title={
          onAir
            ? `Screens are showing ${onAir} — click to switch program (L)`
            : "Nothing on the screens — click to take Lyrics live"
        }
      >
        <span className={styles.onAirDot} />
        {onAir ? `ON AIR · ${onAir.toUpperCase()}` : "STANDBY"}
      </button>

      <button
        className={`${styles.navBtn} ${panel === "settings" ? styles.navBtnActive : ""}`}
        onClick={() => onPanel?.("settings")}
        title="Display settings"
      >
        <Icon d={ICON_SETTINGS} />
        <span>Settings</span>
      </button>
      <button
        className={`${styles.navBtn} ${panel === "stream" ? styles.navBtnActive : ""}`}
        onClick={() => onPanel?.("stream")}
        title="YouTube Live streaming"
      >
        <Icon d={ICON_STREAM} />
        <span>Stream</span>
      </button>
    </header>
  );
}
