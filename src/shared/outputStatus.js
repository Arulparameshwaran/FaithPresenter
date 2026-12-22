/**
 * Live-output status model for the media workspace output selector and
 * monitor badges. Kept dependency-free (no React/Electron imports) so it
 * can be exercised from plain Node tests.
 *
 * LOCAL LIVE reflects only the physical-display program source (Verses vs
 * media on air). STREAM LIVE reflects the FFmpeg/YouTube connection state
 * reported by the main process — an active local presentation must never
 * be confused with an established stream connection, so the two statuses
 * are computed independently and never share a code path.
 */

// Mirrors programOnAir() in shared/media.js.
function programOnAir(state, comp) {
  return !!(
    state?.programs?.[comp] &&
    (state?.[comp]?.layers || []).some((l) => l.visible !== false)
  );
}

/** LOCAL LIVE: Standby until the media program is on air on the screens. */
export function localOutputStatus(state, comp = "localLive") {
  return programOnAir(state, comp)
    ? { key: "onair", label: "ON AIR", tone: "live" }
    : { key: "standby", label: "STANDBY", tone: "idle" };
}

/**
 * STREAM LIVE: the FFmpeg lifecycle state (offline → connecting → live ⇄
 * reconnecting → stopping → offline, plus error). "live" means FFmpeg is
 * transmitting to the ingest endpoint — YouTube Studio remains ground
 * truth for remote ingest. A null/absent status (first paint, IPC not yet
 * answered) reports STANDBY rather than guessing OFFLINE.
 */
export function streamOutputStatus(streamState) {
  const s = streamState?.state;
  if (!s) return { key: "standby", label: "STANDBY", tone: "idle" };
  switch (s) {
    case "live":
      return { key: "onair", label: "ON AIR", tone: "live" };
    case "connecting":
      return { key: "connecting", label: "CONNECTING", tone: "warn" };
    case "reconnecting":
      return { key: "reconnecting", label: "RECONNECTING", tone: "warn" };
    case "stopping":
      return { key: "stopping", label: "STOPPING", tone: "warn" };
    case "error":
      return { key: "error", label: "ERROR", tone: "live" };
    default:
      return { key: "offline", label: "OFFLINE", tone: "idle" };
  }
}
