import { useState } from "react";
import styles from "./SettingsPanel.module.css";
import { useStreamState } from "../../../../shared/stream";
import {
  STREAM_SOURCES,
  RESOLUTIONS,
  FPS_OPTIONS,
  VIDEO_BITRATES,
  AUDIO_BITRATES,
  ENCODERS,
  DEFAULT_STREAM_SETTINGS,
  DEFAULT_INGEST_URL,
} from "../../../../../electron/services/streamSources.js";

const STATE_LABEL = {
  offline: "Offline",
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Reconnecting",
  stopping: "Stopping",
  error: "Error",
};

const ACTIVE_STATES = ["connecting", "live", "reconnecting", "stopping"];

// Furthest stage with positive protocol evidence — NOT proof YouTube is
// receiving (FFmpeg never surfaces YouTube's publish acknowledgement).
const INGEST_LABEL = {
  connecting: "connecting…",
  "tcp-connected": "TCP connected",
  "rtmp-handshake": "RTMP handshake",
  "connect-ack": "connect accepted",
  "publish-sent": "publish sent",
  transmitting: "transmitting",
};

function Section({ title, children }) {
  return (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>{title}</div>
      {children}
    </div>
  );
}

/**
 * YouTube Live streaming controls — Phase 1 (FFmpeg + RTMPS).
 * The stream key is write-only from the renderer: it is sent to the main
 * process once, stored encrypted there, and only a masked hint ever comes
 * back in the status payload.
 */
export default function StreamSection() {
  const st = useStreamState();
  const [keyInput, setKeyInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");

  const cfg = { ...DEFAULT_STREAM_SETTINGS, ...(st?.settings || {}) };
  const state = st?.state || "offline";
  const creds = st?.credentials || {};
  const ffmpeg = st?.ffmpeg || {};
  const stats = st?.stats;
  const active = ACTIVE_STATES.includes(state);
  const canStart = !active && !!creds.configured && ffmpeg.available === true && !busy;

  const run = async (fn) => {
    setBusy(true);
    setLocalError("");
    try {
      await fn();
    } catch (err) {
      setLocalError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = (patch) => {
    setLocalError("");
    window.streamApi?.saveSettings(patch).catch((err) =>
      setLocalError(err?.message || String(err))
    );
  };

  const onSaveKey = () =>
    run(async () => {
      await window.streamApi.saveKey(keyInput.trim(), urlInput.trim());
      setKeyInput("");
      setEditingKey(false);
    });

  const startEditingKey = () => {
    setUrlInput(creds.serverUrl || DEFAULT_INGEST_URL);
    setEditingKey(true);
  };

  const onRemoveKey = () =>
    run(async () => {
      await window.streamApi.removeKey();
      setEditingKey(false);
    });

  const onStart = () =>
    run(async () => {
      await window.streamApi.start(cfg);
    });

  const onStop = () => {
    if ((state === "live" || state === "connecting") &&
        !window.confirm("Stop the live stream? Viewers will see the feed cut.")) {
      return;
    }
    run(() => window.streamApi.stop());
  };

  const stateKey = state ? state[0].toUpperCase() + state.slice(1) : "Offline";
  const badgeClass = `${styles.badge} ${styles[`badge${stateKey}`] || ""}`;

  return (
    <>
      <Section title="YouTube Live">
        <div className={styles.row}>
          <span>Status</span>
          <span className={badgeClass}>{STATE_LABEL[state] || state}</span>
        </div>
        {stats?.uptimeSec > 0 && state === "live" && (
          <div className={styles.streamStats}>
            up {Math.floor(stats.uptimeSec / 60)}:{String(stats.uptimeSec % 60).padStart(2, "0")}
            {" · "}{stats.fps} fps
            {stats.bitrateKbps ? ` · ${Math.round(stats.bitrateKbps / 100) / 10} Mbps` : ""}
            {st?.encoder ? ` · ${st.encoder}` : ""}
          </div>
        )}
        {stats?.framesDropped > 0 && (
          <div className={styles.streamStats}>
            dropped {stats.framesDropped} frame{stats.framesDropped === 1 ? "" : "s"} (encoder behind)
            {stats.frames?.reused ? ` · ${stats.frames.reused} static frames reused` : ""}
          </div>
        )}
        {st?.encoderNote && (
          <div className={styles.hint}>{st.encoderNote}</div>
        )}
        {st?.ingest && (state === "connecting" || state === "live" || state === "reconnecting") && (
          <div className={styles.streamStats}>
            ingest: {INGEST_LABEL[st.ingest] || st.ingest}
            {state === "live" && " — confirm the feed in YouTube Studio"}
          </div>
        )}
        {(st?.lastError || localError) && (
          <div className={styles.streamError}>{localError || st.lastError}</div>
        )}
        {ffmpeg.available === false && (
          <div className={styles.hint}>
            FFmpeg not found — install it ({"`apt install ffmpeg`"} or set{" "}
            <code>FFMPEG_PATH</code>) and restart FaithPresenter.
          </div>
        )}
      </Section>

      <Section title="Stream">
        <button
          className={`${styles.button} ${styles.streamToggle} ${active ? styles.buttonStop : ""}`}
          onClick={active ? onStop : onStart}
          disabled={busy || (active ? state === "stopping" : !canStart)}
        >
          {active
            ? state === "stopping"
              ? "Stopping…"
              : "Stop stream"
            : state === "error"
              ? "Retry stream"
              : "Start streaming"}
        </button>
        {!creds.configured && (
          <div className={styles.hint}>Save a stream key below to enable streaming.</div>
        )}
        {ffmpeg.checking && creds.configured && (
          <div className={styles.hint}>Checking for FFmpeg…</div>
        )}
      </Section>

      <Section title="Ingest server & stream key">
        {creds.configured && !editingKey ? (
          <div className={styles.keySaved}>
            <span>
              {creds.serverUrl} <code>{creds.masked}</code>
            </span>
            <span className={styles.imageControls}>
              <button className={styles.miniBtn} onClick={startEditingKey}>
                Replace
              </button>
              <button className={styles.dangerBtn} onClick={onRemoveKey} disabled={busy}>
                Remove
              </button>
            </span>
          </div>
        ) : (
          <>
            <label className={styles.row}>
              <span>Server URL</span>
              <input
                className={styles.textInput}
                type="text"
                autoComplete="off"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={DEFAULT_INGEST_URL}
              />
            </label>
            <label className={styles.row}>
              <span>Stream key</span>
              <input
                className={styles.textInput}
                type="password"
                autoComplete="off"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Stream key"
              />
            </label>
            <div className={styles.row}>
              <span />
              <button
                className={styles.button}
                onClick={onSaveKey}
                disabled={busy || !keyInput.trim()}
              >
                {creds.configured ? "Save new key" : "Save key"}
              </button>
            </div>
          </>
        )}
        {creds.sessionOnly && (
          <div className={styles.hint}>
            OS encryption is unavailable — the key is kept for this session only
            and will not survive a restart.
          </div>
        )}
        {!creds.encryptionAvailable && !creds.sessionOnly && (
          <div className={styles.hint}>
            OS encryption is unavailable — a saved key cannot be persisted on
            this machine.
          </div>
        )}
        <div className={styles.hint}>
          From YouTube Studio → Go Live → Stream — paste the Server URL and
          Stream key separately (or paste the full ingest URL into either
          field). Streams always connect over RTMPS; plain rtmp:// is upgraded
          automatically. The key is stored encrypted on this device and never
          shown in full or sent back to the renderer.
        </div>
      </Section>

      <Section title="Source & quality">
        <label className={styles.row}>
          <span>Source</span>
          <select
            value={cfg.source}
            disabled={active}
            onChange={(e) => saveSettings({ source: e.target.value })}
          >
            {STREAM_SOURCES.map((s) => (
              <option key={s} value={s}>
                {s === "testcard" ? "Test card (pattern + tone)" : "Program output"}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.row}>
          <span>Resolution</span>
          <select
            value={`${cfg.width}x${cfg.height}`}
            disabled={active}
            onChange={(e) => {
              const [w, h] = e.target.value.split("x").map(Number);
              saveSettings({ width: w, height: h });
            }}
          >
            {RESOLUTIONS.map((r) => (
              <option key={r.label} value={`${r.width}x${r.height}`}>{r.label}</option>
            ))}
          </select>
        </label>
        <label className={styles.row}>
          <span>Frame rate</span>
          <select
            value={cfg.fps}
            disabled={active}
            onChange={(e) => saveSettings({ fps: Number(e.target.value) })}
          >
            {FPS_OPTIONS.map((f) => (
              <option key={f} value={f}>{f} fps</option>
            ))}
          </select>
        </label>
        <label className={styles.row}>
          <span>Video bitrate</span>
          <select
            value={cfg.videoBitrate}
            disabled={active}
            onChange={(e) => saveSettings({ videoBitrate: Number(e.target.value) })}
          >
            {VIDEO_BITRATES.map((b) => (
              <option key={b} value={b}>{b / 1000} Mbps</option>
            ))}
          </select>
        </label>
        <label className={styles.row}>
          <span>Audio bitrate</span>
          <select
            value={cfg.audioBitrate}
            disabled={active}
            onChange={(e) => saveSettings({ audioBitrate: Number(e.target.value) })}
          >
            {AUDIO_BITRATES.map((b) => (
              <option key={b} value={b}>{b} kbps</option>
            ))}
          </select>
        </label>
        <label className={styles.row}>
          <span>Encoder</span>
          <select
            value={cfg.encoder}
            disabled={active}
            onChange={(e) => saveSettings({ encoder: e.target.value })}
          >
            {ENCODERS.map((e) => {
              // "auto" is always available; real encoders come from
              // `ffmpeg -encoders` — a build without the encoder can't use
              // it even though it's listed.
              const detected = e.id === "auto" || ffmpeg.checking || !Array.isArray(ffmpeg.encoders) || ffmpeg.encoders.includes(e.id);
              return (
                <option key={e.id} value={e.id} disabled={!detected}>
                  {e.label}{detected ? "" : " (not in this FFmpeg build)"}
                </option>
              );
            })}
          </select>
        </label>
        <div className={styles.hint}>
          “Program output” streams what the projector displays (verses or
          lyrics on air). Program audio is not streamed yet — the feed carries
          silent audio until a later phase.
        </div>
      </Section>

    </>
  );
}
