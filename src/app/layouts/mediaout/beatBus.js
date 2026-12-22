import { useSyncExternalStore } from "react";

/**
 * Renderer-side beat stream — one shared IPC subscription for every window.
 *
 * The control window's beat detectors report through media:beats; the main
 * process rebroadcasts to all windows. Beat payloads look like
 *   { comp: "preview"|"localLive"|"streamLive", kind: "beat", bpm }
 *   { comp: "preview"|"localLive"|"streamLive", kind: "tempo", bpm, conf, level }
 * "comp" matches the MediaStage composition name, so a crowd shot only
 * pulses for the composition it lives in.
 */

let started = false;
const subs = new Set();
const tempo = {}; // comp -> last tempo payload

export function subscribeBeats(fn) {
  if (!started) {
    started = true;
    window.mediaApi?.onBeats?.((p) => {
      if (!p || !p.comp) return;
      if (p.kind === "tempo") tempo[p.comp] = p;
      for (const f of subs) {
        try {
          f(p);
        } catch {
          /* a bad listener must not break the stream */
        }
      }
    });
  }
  subs.add(fn);
  return () => subs.delete(fn);
}

/** Last tempo estimate for a composition (bpm/conf/level), if any. */
export function getBeatTempo(comp) {
  return tempo[comp] || null;
}

/**
 * React hook: detected BPM for a composition (0 until the detector locks).
 * Re-renders only when the reported BPM actually changes.
 */
export function useBeatTempo(comp) {
  return useSyncExternalStore(
    (onChange) => {
      if (!comp) return () => {};
      return subscribeBeats((m) => {
        if (m.comp === comp) onChange();
      });
    },
    () => (comp ? tempo[comp]?.bpm || 0 : 0)
  );
}
