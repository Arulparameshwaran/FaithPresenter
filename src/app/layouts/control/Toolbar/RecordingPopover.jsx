import { useEffect, useRef, useState } from "react";
import styles from "./RecordingPopover.module.css";

const DEFAULTS = {
  source: "localLive",
  mode: "audioVideo",
  container: "mkv",
  quality: "medium",
  audioBitrate: 192,
  displayId: "",
};

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
}

function formatElapsed(seconds = 0) {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export default function RecordingPopover({ onClose }) {
  const [settings, setSettings] = useState(DEFAULTS);
  const [available, setAvailable] = useState({ displays: [], ffmpeg: { checking: true } });
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rootRef = useRef(null);
  const api = window.recordingApi;
  const active = ["recording", "paused", "stopping"].includes(status?.state) ||
    (status?.state === "error" && !!status.outputPath);

  useEffect(() => {
    if (!api) return undefined;
    let alive = true;
    api.getSources()
      .then((result) => {
        if (!alive) return;
        setAvailable(result);
        setStatus(result.status);
        const displayId = result.displays?.[0]?.id || "";
        if (displayId) setSettings((current) => ({ ...current, displayId }));
      })
      .catch((err) => setError(err.message));
    const unsubscribe = api.onStatus((next) => {
      if (alive) {
        setStatus(next);
        setAvailable((current) => ({ ...current, ffmpeg: next.ffmpeg }));
      }
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [api]);

  // Light-dismiss: Escape or a press anywhere outside the popover closes it.
  // Listen on pointerdown (not click) so the press that opens the popover
  // cannot be seen as an outside click, and ignore the toolbar triggers —
  // their own click handlers toggle the popover open/closed.
  useEffect(() => {
    const onDown = (e) => {
      if (e.target?.closest?.("[data-recording-trigger]")) return;
      if (rootRef.current && !rootRef.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const update = (patch) => setSettings((current) => ({ ...current, ...patch }));
  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      const next = await action();
      if (next) setStatus(next);
    } catch (err) {
      setError(err.message || "Recording action failed");
    } finally {
      setBusy(false);
    }
  };
  const start = () => run(() => api.start(settings));
  const stop = () => run(() => api.stop());

  return (
    <section ref={rootRef} className={styles.popover} aria-label="Recording controls">
      <header className={styles.header}>
        <div>
          <strong>Recording</strong>
          <span className={styles.state} data-recording={status?.state === "recording"}>
            {status?.state === "recording" ? `Recording · ${formatElapsed(status.elapsedSec)}` : status?.state === "paused" ? `Paused · ${formatElapsed(status.elapsedSec)}` : status?.state === "stopping" ? "Finalizing…" : status?.state === "error" ? "Error" : "Ready"}
          </span>
        </div>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Close recording controls">×</button>
      </header>

      {status?.lastError && <p className={styles.error}>{status.lastError}</p>}
      {error && <p className={styles.error}>{error}</p>}
      {!active ? (
        <>
          <label className={styles.field}>
            Source
            <select value={settings.source} onChange={(e) => update({ source: e.target.value })}>
              <option value="display">Display</option>
              <option value="localLive">Local Live</option>
              <option value="streamLive">Stream Live</option>
            </select>
          </label>
          {settings.source === "display" && (
            <label className={styles.field}>
              Physical display
              <select value={settings.displayId} onChange={(e) => update({ displayId: e.target.value })}>
                {available.displays.map((display) => (
                  <option key={display.id} value={display.id}>
                    {display.label} · {display.width}×{display.height}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={styles.field}>
            Recording mode
            <select value={settings.mode} onChange={(e) => update({ mode: e.target.value })}>
              <option value="audioVideo">Audio + Video</option>
              <option value="audioOnly">Audio-only (MP3)</option>
            </select>
          </label>
          {settings.mode === "audioVideo" && (
            <>
              <label className={styles.field}>
                Format
                <select value={settings.container} onChange={(e) => update({ container: e.target.value })}>
                  <option value="mkv">MKV · H.264 / AAC</option>
                  <option value="mp4">MP4 · H.264 / AAC</option>
                </select>
              </label>
              <label className={styles.field}>
                Video quality
                <select value={settings.quality} onChange={(e) => update({ quality: e.target.value })}>
                  <option value="low">Low · 480p 30fps</option>
                  <option value="medium">Medium · 720p 30fps</option>
                  <option value="high">High · 1080p 30fps</option>
                </select>
              </label>
            </>
          )}
          <label className={styles.field}>
            Audio bitrate
            <select value={settings.audioBitrate} onChange={(e) => update({ audioBitrate: Number(e.target.value) })}>
              <option value="128">128 kbps</option>
              <option value="192">192 kbps</option>
              <option value="320">320 kbps</option>
            </select>
          </label>
          <div className={styles.folder}>
            <span title={status?.folder}>{status?.folder || "Default Videos folder"}</span>
            <button type="button" onClick={() => run(() => api.chooseFolder())}>Choose…</button>
            <button type="button" onClick={() => run(() => api.openFolder())}>Open</button>
          </div>
          <p className={styles.note}>
            {available.ffmpeg?.checking
              ? "Checking FFmpeg…"
              : available.ffmpeg?.available
                ? `FFmpeg ready${available.ffmpeg.encoder && available.ffmpeg.encoder !== "libx264" ? ` · ${available.ffmpeg.encoder} (software fallback enabled)` : " · software encoder"}.`
                : available.ffmpeg?.error || "FFmpeg is unavailable."}
          </p>
          {settings.source === "display" && !available.displays.length && (
            <p className={styles.error}>No FaithPresenter display window is available.</p>
          )}
          <button
            type="button"
            className={styles.primary}
            disabled={busy || available.ffmpeg?.checking || !available.ffmpeg?.available || (settings.source === "display" && !settings.displayId)}
            onClick={start}
          >
            Start recording
          </button>
        </>
      ) : (
        <>
          <p className={styles.output} title={status.outputPath}>{status.outputPath}</p>
          {status.audioAvailable === false && <p className={styles.error}>Audio unavailable for the selected program source.</p>}
          <div className={styles.actions}>
            {status.canPause && status.state === "recording" && (
              <button type="button" disabled={busy} onClick={() => run(() => api.pause())}>Pause</button>
            )}
            {status.canPause && status.state === "paused" && (
              <button type="button" disabled={busy} onClick={() => run(() => api.resume())}>Resume</button>
            )}
            <button type="button" className={styles.danger} disabled={busy || status.state === "stopping"} onClick={stop}>Stop &amp; save</button>
          </div>
          {!status.canPause && status.state === "recording" && (
            <p className={styles.note}>Pause/resume is unavailable on Windows.</p>
          )}
        </>
      )}

      <div className={styles.history}>
        <strong>Recent recordings</strong>
        {status?.history?.length ? status.history.slice(0, 5).map((item) => (
          <div className={styles.historyItem} key={item.id}>
            <span title={item.filePath}>
              {item.fileName}
              <small>{formatBytes(item.sizeBytes)}{item.durationSec ? ` · ${item.durationSec}s` : ""}</small>
            </span>
            <button type="button" aria-label={`Show ${item.fileName} in folder`} onClick={() => run(() => api.openFolder(item.filePath))}>Show</button>
          </div>
        )) : <span className={styles.empty}>Completed files will appear here.</span>}
      </div>
    </section>
  );
}
