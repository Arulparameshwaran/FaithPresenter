export function activeElapsedMs(recording, state, now = Date.now()) {
  if (!recording) return 0;
  const accumulated = Number.isFinite(recording.activeElapsedMs) ? recording.activeElapsedMs : 0;
  if (state !== "recording" || !Number.isFinite(recording.activeSegmentStartedAt)) {
    return accumulated;
  }
  return accumulated + Math.max(0, now - recording.activeSegmentStartedAt);
}

export function finishActiveSegment(recording, now = Date.now()) {
  if (!recording || !Number.isFinite(recording.activeSegmentStartedAt)) {
    return activeElapsedMs(recording, "paused", now);
  }
  recording.activeElapsedMs = activeElapsedMs(recording, "recording", now);
  recording.activeSegmentStartedAt = null;
  return recording.activeElapsedMs;
}
