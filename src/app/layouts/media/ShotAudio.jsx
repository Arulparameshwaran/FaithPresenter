import { volumeToDb, AUDIO_TYPES } from "./shotConsts";
import styles from "./MediaLayout.module.css";

const TYPE_LABEL = { audio: "Audio", video: "Video", camera: "Camera", mic: "Microphone" };

function SpeakerIcon({ muted }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H2v6h4l5 4z" fill={muted ? "none" : "currentColor"} />
      {muted ? (
        <>
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </>
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </>
      )}
    </svg>
  );
}

function HeadphoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 14v-2a9 9 0 0 1 18 0v2" />
      <path d="M21 14a4 4 0 0 1-4 4h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 14a4 4 0 0 0 4 4h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
    </svg>
  );
}

/**
 * "Audio" tab — one compact channel strip, Wirecast Audio Properties feel.
 * Everything patches the shot and is applied live by MediaEngine's channel
 * strips; the meter taps the shot's own analyser in the edited composition.
 */
export default function ShotAudio({ shot, onPatch }) {
  const type = shot.type;
  if (!AUDIO_TYPES.has(type)) return null;

  const volume = shot.volume ?? 1;
  const pan = shot.pan ?? 0;
  const mode = shot.channelMode || "stereo";

  // Sources that can't produce sound right now get an explanatory note.
  const silentReason = (() => {
    if (shot.muted) return "Muted — the fader is at zero.";
    if ((type === "video" || type === "audio") && !shot.media?.path) {
      return "No file loaded — pick one on the Source tab.";
    }
    if (type === "camera" && !shot.audioDeviceId) {
      return "No camera audio — pick an input on the Source tab.";
    }
    return "";
  })();

  return (
    <div className={styles.audCard}>
      {/* Strip header — name, mute, monitor, mix-minus */}
      <div className={styles.audStripTop}>
        <span className={styles.typeChip} data-type={type}>
          {TYPE_LABEL[type]}
        </span>
        <span className={styles.audStripName} title={shot.name || ""}>
          {shot.name || "Shot"}
        </span>
        <button
          className={`${styles.iconBtn} ${styles.iconBtnLg} ${shot.muted ? styles.iconBtnOff : ""}`}
          onClick={() => onPatch({ muted: !shot.muted })}
          title={shot.muted ? "Unmute source" : "Mute source (silences program + monitor)"}
          aria-label={shot.muted ? "Unmute" : "Mute"}
          aria-pressed={!!shot.muted}
        >
          <SpeakerIcon muted={!!shot.muted} />
        </button>
      </div>
      <div className={styles.audStripToggles}>
        <label
          className={styles.chk}
          title="Monitor: include this source in the local mix you hear. Does NOT affect program output."
        >
          <input
            type="checkbox"
            checked={shot.monitor !== false}
            onChange={(e) => onPatch({ monitor: e.target.checked })}
          />
          <HeadphoneIcon /> Monitor
        </label>
        <label
          className={styles.chk}
          title="Mix-Minus: exclude this source from local monitoring only (anti-feedback for your own mic/camera). Program output is unaffected."
        >
          <input
            type="checkbox"
            checked={!!shot.mixMinus}
            onChange={(e) => onPatch({ mixMinus: e.target.checked })}
          />
          Mix-Minus
        </label>
      </div>

      {/* Fader */}
      <div className={styles.audRow}>
        <span className={styles.audRowLabel}>Vol</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onDoubleClick={() => onPatch({ volume: 1 })}
          onChange={(e) => onPatch({ volume: Number(e.target.value) })}
          style={{ flex: 1 }}
          aria-label="Volume"
        />
        <span className={styles.mono} style={{ minWidth: 34, textAlign: "right" }}>
          {Math.round(volume * 100)}%
        </span>
        <span className={styles.mono} style={{ minWidth: 52, textAlign: "right" }} title="Volume in dB (20·log10)">
          {volumeToDb(volume)}
        </span>
      </div>

      {/* Pan */}
      <div className={styles.audRow}>
        <span className={styles.audRowLabel}>Pan</span>
        <span className={styles.panMark}>L</span>
        <input
          type="range"
          min={-1}
          max={1}
          step={0.01}
          value={pan}
          onDoubleClick={() => onPatch({ pan: 0 })}
          onChange={(e) => {
            let v = Number(e.target.value);
            if (Math.abs(v) < 0.02) v = 0; // center detent
            onPatch({ pan: v });
          }}
          style={{ flex: 1 }}
          aria-label="Pan"
        />
        <span className={styles.panMark}>R</span>
        <span className={styles.mono} style={{ minWidth: 30, textAlign: "right" }}>
          {pan === 0 ? "C" : pan > 0 ? `R${Math.round(pan * 100)}` : `L${Math.round(-pan * 100)}`}
        </span>
      </div>

      {/* Channel mode */}
      <div className={styles.audRow}>
        <span className={styles.audRowLabel}>Ch</span>
        <div className={styles.segRow} role="group" aria-label="Channel mode">
          {[
            ["stereo", "Stereo"],
            ["left", "L"],
            ["right", "R"],
            ["mono", "Mono"],
          ].map(([v, label]) => (
            <button
              key={v}
              className={`${styles.segBtn} ${mode === v ? styles.segBtnActive : ""}`}
              onClick={() => onPatch({ channelMode: v })}
              aria-pressed={mode === v}
              title={
                v === "stereo" ? "Pass both channels through"
                : v === "left" ? "Left channel on both outputs"
                : v === "right" ? "Right channel on both outputs"
                : "Downmix L+R to mono"
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Mic input processing */}
      {type === "mic" && (
        <div className={styles.audRow}>
          <span className={styles.audRowLabel}>FX</span>
          <div className={styles.audFx}>
            {(
              [
                ["echoCancellation", "Echo cancel", shot.echoCancellation !== false],
                ["noiseSuppression", "Noise suppr.", shot.noiseSuppression !== false],
                ["autoGainControl", "Auto gain", !!shot.autoGainControl],
              ]
            ).map(([k, label, on]) => (
              <label key={k} className={styles.chk} title={`Toggle ${label} — reopens the mic capture`}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => onPatch({ [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      )}

      {silentReason && <div className={styles.hint}>{silentReason}</div>}
      {(type === "video" || type === "audio") && (
        <div className={styles.hint}>
          File audio uses the same strip — pan/channels/monitor apply to embedded audio.
          Double-click a slider to reset it.
        </div>
      )}
    </div>
  );
}
