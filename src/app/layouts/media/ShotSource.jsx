import { mediaApi } from "../../../shared/media";
import { Row, Section, Transport } from "./shotUi";
import DeviceSelect from "./DeviceSelect";
import styles from "./MediaLayout.module.css";

const pickKind = (type) =>
  type === "image" ? "image" : type === "video" ? "video" : type === "ppt" ? "ppt" : "audio";

function FilePicker({ shot, type, onPatch }) {
  const pick = async () => {
    const kind = pickKind(type);
    const file = await mediaApi()?.pickFile(kind);
    if (file) {
      onPatch({
        media: { path: file.path, name: file.name, kind: file.kind || kind },
        name: file.name.replace(/\.[^.]+$/, ""),
        playback: { time: 0 },
      });
    }
  };
  return (
    <Section title="Media" defaultOpen>
      <div className={styles.fileRow}>
        <span className={styles.fileName} title={shot.media?.path || ""}>
          {shot.media?.name || "No file"}
        </span>
        <button className={styles.btn} onClick={pick}>
          {shot.media ? "Change" : "Choose…"}
        </button>
        {shot.media && (
          <button
            className={styles.btn}
            onClick={() => onPatch({ media: null, playback: { time: 0 } })}
          >
            Remove
          </button>
        )}
      </div>
      {shot.media?.path && (
        <div className={styles.hint} title={shot.media.path}>
          {shot.media.path}
        </div>
      )}
    </Section>
  );
}

function FitRow({ shot, onPatch, types }) {
  if (!types.has(shot.type)) return null;
  return (
    <Row label="Fit">
      <select value={shot.fit || "cover"} onChange={(e) => onPatch({ fit: e.target.value })}>
        <option value="cover">Fill frame (crops edges)</option>
        <option value="contain">Fit inside (shows backdrop)</option>
        <option value="stretch">Stretch to fill (distorts)</option>
      </select>
    </Row>
  );
}

const FIT_SOURCE_TYPES = new Set(["image", "video", "ppt"]);

/**
 * "Source" tab — where the shot's content/device comes from.
 * image/video/audio/ppt: file picker + fit + transport (A/V).
 * camera: capture device settings. mic: input device.
 */
export default function ShotSource({ shot, onPatch }) {
  const type = shot.type;

  if (type === "camera") {
    return (
      <>
        <Section title="Camera device" defaultOpen>
          <Row label="Device">
            <DeviceSelect
              kind="video"
              value={shot.deviceId}
              onChange={(v) => onPatch({ deviceId: v })}
            />
          </Row>
          <Row label="Facing">
            <select
              value={shot.facingMode || "user"}
              onChange={(e) => onPatch({ facingMode: e.target.value })}
            >
              <option value="user">Front</option>
              <option value="environment">Back</option>
            </select>
          </Row>
          <Row label="Resolution">
            <select
              value={shot.resolution || "auto"}
              onChange={(e) => onPatch({ resolution: e.target.value })}
            >
              <option value="auto">Auto</option>
              <option value="1080p">1080p</option>
              <option value="720p">720p</option>
              <option value="480p">480p</option>
            </select>
          </Row>
          <Row label="Frame rate">
            <select
              value={shot.frameRate || "auto"}
              onChange={(e) => onPatch({ frameRate: e.target.value })}
            >
              <option value="auto">Auto</option>
              <option value="24">24 fps</option>
              <option value="30">30 fps</option>
              <option value="60">60 fps</option>
            </select>
          </Row>
          <Row label="Mirror (self-view)">
            <input
              type="checkbox"
              checked={!!shot.mirror}
              onChange={(e) => onPatch({ mirror: e.target.checked })}
            />
            <span className={styles.mono}>flips the picture horizontally</span>
          </Row>
          <div className={styles.hint}>
            Each output window opens its own capture of the selected camera.
          </div>
        </Section>
        <Section title="Audio input" defaultOpen={false}>
          <Row label="Microphone">
            <DeviceSelect
              kind="audio"
              value={shot.audioDeviceId === "default" ? "" : shot.audioDeviceId ?? "__none__"}
              allowNone
              onChange={(v) =>
                onPatch({
                  // "" (default) -> "default" sentinel; "__none__" -> null
                  audioDeviceId: v === "__none__" ? null : v === null ? "default" : v,
                })
              }
            />
          </Row>
          <div className={styles.hint}>
            Camera audio is captured by the control window&apos;s audio engine —
            it is not taken from the camera video stream. Use &quot;No audio&quot;
            to run silent. Fader/pan/meter live on the Audio tab.
          </div>
        </Section>
      </>
    );
  }

  if (type === "mic") {
    return (
      <Section title="Microphone" defaultOpen>
        <Row label="Device">
          <DeviceSelect
            kind="audio"
            value={shot.deviceId}
            onChange={(v) => onPatch({ deviceId: v })}
          />
        </Row>
        <div className={styles.hint}>
          Captured in the control window&apos;s audio engine for both Preview
          and Live. Input processing (echo cancellation etc.) is on the Audio
          tab — changing it reopens the capture.
        </div>
      </Section>
    );
  }

  if (["image", "video", "audio", "ppt"].includes(type)) {
    return (
      <>
        <FilePicker shot={shot} type={type} onPatch={onPatch} />
        {(type === "image" || type === "video" || type === "ppt") && (
          <Section title="Frame" defaultOpen={false}>
            <FitRow shot={shot} onPatch={onPatch} types={FIT_SOURCE_TYPES} />
          </Section>
        )}
        {(type === "video" || type === "audio") && (
          <Section title="Transport" defaultOpen>
            <Transport shot={shot} onPatch={onPatch} />
            <div className={styles.hint}>
              Audio is heard and metered only in the control window&apos;s
              engine — displays stay silent slaves. Volume/pan/mute are on the
              Audio tab.
            </div>
          </Section>
        )}
      </>
    );
  }

  return null;
}
