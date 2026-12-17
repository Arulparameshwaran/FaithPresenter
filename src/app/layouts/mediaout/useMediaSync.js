import { useEffect } from "react";

const DRIFT_TOLERANCE = 0.4; // seconds — seek only beyond this

/**
 * Keep a slave <video>/<audio> element in sync with the shared
 * layer.playback clock broadcast by the main process. The control window's
 * media engine owns the real clocks; every other renderer corrects drift.
 * `layer` is the flat shot (playback + playbackRate live on it).
 */
export function useMediaSync(ref, layer) {
  const playback = layer?.playback;

  useEffect(() => {
    const el = ref.current;
    if (!el || !(el instanceof HTMLMediaElement) || !playback) return;
    const target = playback.time || 0;
    if (el.readyState >= 1) {
      // Loop-aware drift: right after a wrap the shared clock can still hold
      // the pre-wrap (~end) time for one report cycle while currentTime just
      // reset to ~0 — comparing modulo duration avoids yanking the element
      // back to the tail every loop.
      let diff = target - el.currentTime;
      const dur = el.duration;
      if (el.loop && Number.isFinite(dur) && dur > 0) {
        diff -= Math.round(diff / dur) * dur;
      }
      if (Math.abs(diff) > DRIFT_TOLERANCE) {
        try {
          el.currentTime = target;
        } catch {
          // seek before metadata — ignore, next tick will retry
        }
      }
    }
    if (playback.playing) {
      if (el.paused) el.play().catch(() => {});
    } else if (!el.paused) {
      el.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback?.playing, playback?.time, ref]);

  useEffect(() => {
    const el = ref.current;
    if (el instanceof HTMLMediaElement) el.loop = !!playback?.loop;
  }, [playback?.loop, ref]);

  useEffect(() => {
    const el = ref.current;
    if (el instanceof HTMLMediaElement) {
      el.playbackRate = layer?.playbackRate ?? 1;
    }
  }, [layer?.playbackRate, ref]);
}
