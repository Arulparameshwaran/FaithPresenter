import { COMP_LABELS } from "../../../shared/media";
import styles from "./MediaLayout.module.css";

const TYPE_ICON = { audio: "AUD", video: "VID", camera: "CAM", mic: "MIC" };

function isAudioSource(shot) {
  if (!shot) return false;
  if (shot.type === "audio" || shot.type === "video") return !!shot.media?.path;
  if (shot.type === "mic") return true;
  if (shot.type === "camera") return !!shot.audioDeviceId;
  return false;
}

/**
 * Compact "Mixer" pane — one strip per audio-producing shot in the
 * composition being edited. Scope monitoring stays on the headphone
 * buttons beside the flanking meter strips.
 */
export default function MixerTab({ comp, layers, onPatchShot, onSelectShot }) {
  const sources = [];
  for (const l of layers || []) {
    if (l.visible === false || l.previewOff) continue;
    const shot = l.shots?.find((s) => s.id === l.activeShot) || l.shots?.[0];
    if (isAudioSource(shot)) sources.push({ layer: l, shot });
  }

  return (
    <div className={styles.mixer}>
      {/* Channel strips */}
      {sources.length === 0 && (
        <div className={styles.empty}>
          No audio sources in {COMP_LABELS[comp] || String(comp).toUpperCase()}
        </div>
      )}
      {sources.map(({ layer, shot }) => {
        const vol = shot.volume ?? 1;
        const patch = (p) => onPatchShot?.(layer.id, shot.id, p);
        return (
          <div key={shot.id} className={styles.mixStrip}>
            <div className={styles.mixStripTop}>
              <span className={styles.typeChip} data-type={shot.type}>
                {TYPE_ICON[shot.type] || "AUDIO"}
              </span>
              <button
                className={styles.mixName}
                onClick={() => onSelectShot?.(layer.id, shot.id)}
                title={`${shot.name || "Shot"} — click to edit in Shot Editor`}
              >
                {shot.name || "Shot"}
              </button>
              <span className={styles.mono}>{layer.name || ""}</span>
            </div>
            <div className={styles.mixControls}>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={vol}
                onChange={(e) => patch({ volume: Number(e.target.value) })}
                aria-label={`${shot.name} volume`}
                title="Volume"
              />
              <button
                className={styles.iconBtn}
                data-on={!shot.muted || undefined}
                onClick={() => patch({ muted: !shot.muted })}
                title={shot.muted ? "Unmute" : "Mute"}
                aria-label={shot.muted ? "Unmute" : "Mute"}
                aria-pressed={!!shot.muted}
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 5 6 9H2v6h4l5 4z" />
                  {shot.muted ? (
                    <>
                      <line x1="22" y1="9" x2="16" y2="15" />
                      <line x1="16" y1="9" x2="22" y2="15" />
                    </>
                  ) : (
                    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                  )}
                </svg>
              </button>
              <button
                className={styles.iconBtn}
                data-on={shot.monitor !== false || undefined}
                onClick={() => patch({ monitor: !(shot.monitor !== false) })}
                title="Monitor — include in local mix (does not affect program)"
                aria-label="Toggle monitor"
                aria-pressed={shot.monitor !== false}
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 14v-2a9 9 0 0 1 18 0v2" />
                  <path d="M21 14a4 4 0 0 1-4 4h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 14a4 4 0 0 0 4 4h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                </svg>
              </button>
              <button
                className={styles.iconBtn}
                data-on={!!shot.mixMinus || undefined}
                onClick={() => patch({ mixMinus: !shot.mixMinus })}
                title="Mix-Minus — exclude from local monitoring only (anti-feedback)"
                aria-label="Toggle mix-minus"
                aria-pressed={!!shot.mixMinus}
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
              <span className={styles.mono} title="Pan">
                {shot.pan === 0 || shot.pan == null ? "C" : shot.pan > 0 ? `R${Math.round(shot.pan * 100)}` : `L${Math.round(-shot.pan * 100)}`}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
