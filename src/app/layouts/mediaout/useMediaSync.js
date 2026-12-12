import { useEffect } from "react";

const DRIFT_TOLERANCE = 0.4; // seconds — seek only beyond this

/**
 * Keep a slave <video>/<audio> element in sync with the shared
 * layer.playback clock broadcast by the main process. The control window's
 * media engine owns the real clocks; every other renderer corrects drift.
 */
export function useMediaSync(ref, playback) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !playback) return;
    const target = playback.time || 0;
    if (el.readyState >= 1 && Math.abs(el.currentTime - target) > DRIFT_TOLERANCE) {
      try {
        el.currentTime = target;
      } catch {
        // seek before metadata — ignore, next tick will retry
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
    if (el) el.loop = !!playback?.loop;
  }, [playback?.loop, ref]);
}
