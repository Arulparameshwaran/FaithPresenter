import { useEffect, useRef } from "react";
import { useMediaState, mediaUrl, flatLayer } from "../../../shared/media";
import * as bus from "./audioBus";
import { BeatDetector } from "./beatDetect";

const COMPS = ["preview", "live"];
const REPORT_MS = 250;
const SEEK_TOLERANCE = 0.6; // engine is the clock master — only real seeks exceed this

const key = (comp, id) => `${comp}:${id}`;
const chanId = (comp, id) => `L:${comp}:${id}`;

/**
 * Hidden playback engine mounted only in the media control window.
 *
 * - Owns the real playback clocks for BOTH compositions and reports them to
 *   the main process (media:timeBatch), which broadcasts to every renderer.
 * - LIVE audio-capable layers are routed through the WebAudio program bus
 *   (per-layer gain -> analyser -> speakers), so the operator hears exactly
 *   what the stream hears and the visualizer taps the same signal.
 * - PREVIEW elements route through a silent bus scope (analyser only) so the
 *   preview visualizer shows real audio while staying inaudible.
 * - Microphone layers (live only) are captured via getUserMedia into the bus.
 */
export default function MediaEngine() {
  const state = useMediaState();
  const stateRef = useRef(state);
  const hostRef = useRef(null);
  const entries = useRef(new Map()); // "comp:layerId" -> entry
  const detectors = useRef(new Map()); // scope -> BeatDetector

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const layerFor = (comp, id) =>
    stateRef.current?.[comp]?.layers?.find((l) => l.id === id);

  const maybePlay = (e) => {
    if (e.kind === "mic" || !e.el) return;
    // An ended element with loop enabled must still be (re)started — play()
    // on ended media rewinds to the start and the loop flag keeps it going.
    if (e.el.paused && (!e.el.ended || e.el.loop)) {
      e.el.play().catch(() => {
        e.awaitingGesture = true;
      });
    }
  };

  const applyEntry = (e, layer) => {
    if (e.kind === "mic") {
      const v = layer.muted ? 0 : layer.volume ?? 1;
      bus.setChannelGain(e.chan, v, "live");
      return;
    }
    const el = e.el;
    const src = mediaUrl(layer.media?.path);
    if (src && el.getAttribute("src") !== src) {
      el.src = src;
      e.endedFlag = false;
    }
    el.loop = !!layer.playback?.loop;
    el.playbackRate = layer.playbackRate ?? 1;
    const target = layer.playback?.time || 0;
    if (el.readyState >= 1) {
      // Loop-aware drift: playback.time can still hold the pre-wrap (~end)
      // time for one report cycle while currentTime already wrapped — compare
      // modulo duration so the wrap isn't "corrected" back to the tail.
      let diff = target - el.currentTime;
      const dur = el.duration;
      if (layer.playback?.loop && Number.isFinite(dur) && dur > 0) {
        diff -= Math.round(diff / dur) * dur;
      }
      if (Math.abs(diff) > SEEK_TOLERANCE) {
        try {
          el.currentTime = target;
        } catch {
          /* seek raced with metadata load */
        }
      }
    }
    // PREVIEW is a scrub-only surface: its elements are seek clocks, never
    // players — only the LIVE composition actually plays on air.
    if (layer.playback?.playing && e.comp !== "preview") {
      maybePlay(e);
    } else {
      e.awaitingGesture = false;
      if (!el.paused) el.pause();
    }
    if (e.bus) {
      bus.setChannelGain(e.chan, layer.muted ? 0 : layer.volume ?? 1, e.scope);
    } else if (e.comp === "live") {
      // Fallback when WebAudio routing failed: direct element output
      el.muted = !!layer.muted;
      el.volume = Math.max(0, Math.min(1, layer.volume ?? 1));
    }
  };

  const reportNow = () => {
    const updates = [];
    const st = stateRef.current;
    for (const e of entries.current.values()) {
      if (e.kind === "mic" || !e.el) continue;
      const raw = st?.[e.comp]?.layers?.find((l) => l.id === e.layerId);
      const layer = raw ? flatLayer(raw) : null;
      if (!layer) continue;
      const pb = layer.playback;
      // Paused entries report once when their duration becomes known so the
      // control UI gets a real scrub range; playing entries report every tick.
      const dur = Number.isFinite(e.el.duration) ? e.el.duration : 0;
      const durNew = dur > 0 && dur !== e.lastDur;
      e.lastDur = dur || e.lastDur;
      if (!pb?.playing && !durNew) continue;
      const ended = !!e.el.ended;
      updates.push({
        comp: e.comp,
        layerId: e.layerId,
        time: e.el.currentTime || 0,
        duration: Number.isFinite(e.el.duration) ? e.el.duration : 0,
        ended,
      });
    }
    if (updates.length) window.mediaApi?.timeBatch?.(updates);
  };

  const createEntry = (comp, layer, host) => {
    const id = layer.id;
    const chan = chanId(comp, id);
    const entry = {
      comp,
      scope: comp === "live" ? "live" : "preview",
      layerId: id,
      chan,
      kind: layer.type === "mic" ? "mic" : layer.type,
      el: null,
      bus: false,
      stream: null,
      endedFlag: false,
      awaitingGesture: false,
    };

    const onMediaEvent = () => {
      entry.endedFlag = !!entry.el?.ended;
      reportNow();
    };

    if (entry.kind === "mic") {
      navigator.mediaDevices
        ?.getUserMedia({
          audio: {
            deviceId: layer.deviceId ? { exact: layer.deviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
          },
        })
        .then((stream) => {
          if (entries.current.get(key(comp, id)) !== entry) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          entry.stream = stream;
          bus.attachStream(stream, chan, "live");
        })
        .catch(() => {});
      return entry;
    }

    const el = document.createElement(layer.type === "video" ? "video" : "audio");
    el.crossOrigin = "anonymous";
    el.preload = "auto";
    el.playsInline = true;
    el.style.cssText = "position:fixed;left:-10000px;top:0;width:8px;height:8px;opacity:0;pointer-events:none;";
    host.appendChild(el);
    entry.el = el;

    // WebAudio path for both comps: element -> per-layer gain -> scope bus.
    // "live" reaches speakers; "preview" stops at its analyser (silent), so the
    // preview visualizer shows real audio without doubling output.
    // el.muted/volume stay neutral; the gain node owns loudness.
    el.muted = false;
    el.volume = 1;
    entry.bus = !!bus.attachElement(el, chan, entry.scope);
    if (!entry.bus && comp === "live") {
      // CORS fallback — element outputs directly
      el.muted = !!layer.muted;
      el.volume = layer.volume ?? 1;
    } else if (!entry.bus) {
      el.muted = true; // preview fallback stays a silent clock
    }

    for (const ev of ["play", "pause", "seeked", "ended"]) {
      el.addEventListener(ev, onMediaEvent);
    }
    return entry;
  };

  const destroyEntry = (entry) => {
    if (entry.stream) entry.stream.getTracks().forEach((t) => t.stop());
    bus.detachChannel(entry.chan, entry.scope);
    if (entry.el) {
      entry.el.pause();
      entry.el.removeAttribute("src");
      entry.el.load();
      entry.el.remove();
    }
  };

  // Reconcile desired elements against current state
  useEffect(() => {
    if (!state || !hostRef.current) return;
    for (const comp of COMPS) {
      const layers = state[comp]?.layers || [];
      const want = new Map();
      for (const l of layers) {
        const f = flatLayer(l);
        if (!f) continue;
        if ((f.type === "video" || f.type === "audio") && f.media?.path) {
          want.set(key(comp, l.id), f);
        } else if (f.type === "mic" && comp === "live") {
          want.set(key(comp, l.id), f);
        }
      }
      for (const [k, e] of entries.current) {
        if (k.startsWith(`${comp}:`) && !want.has(k)) {
          destroyEntry(e);
          entries.current.delete(k);
        }
      }
      for (const [k, l] of want) {
        let e = entries.current.get(k);
        if (!e) {
          e = createEntry(comp, l, hostRef.current);
          entries.current.set(k, e);
        }
        applyEntry(e, l);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Periodic clock reports + gesture unlock/retry
  useEffect(() => {
    const id = setInterval(reportNow, REPORT_MS);
    const kick = () => {
      bus.ensureAudio();
      for (const e of entries.current.values()) {
        if (e.awaitingGesture) {
          const raw = layerFor(e.comp, e.layerId);
          const layer = raw ? flatLayer(raw) : null;
          if (layer) applyEntry(e, layer);
        }
      }
      reportNow();
    };
    window.addEventListener("pointerdown", kick);
    window.addEventListener("keydown", kick);
    return () => {
      clearInterval(id);
      window.removeEventListener("pointerdown", kick);
      window.removeEventListener("keydown", kick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Beat detectors: one per program scope, tapped off the bus master. Beats
  // and tempo estimates are forwarded to the main process, which rebroadcasts
  // them to every window so beat-synced shots (crowd) stay in time on all
  // displays even though they are muted slaves.
  useEffect(() => {
    if (!state) return;
    bus.ensureAudio();
    for (const scope of ["live", "preview"]) {
      if (detectors.current.has(scope)) continue;
      const tap = bus.beatTap(scope);
      if (!tap) continue;
      const det = new BeatDetector(tap, {
        onBeat: (b) =>
          window.mediaApi?.sendBeats?.({ comp: scope, kind: "beat", bpm: b.bpm }),
        onTempo: (t) =>
          window.mediaApi?.sendBeats?.({
            comp: scope,
            kind: "tempo",
            bpm: t.bpm,
            conf: t.conf,
            level: t.level,
          }),
      });
      det.start();
      detectors.current.set(scope, det);
    }
  }, [state]);

  // Cleanup on unmount
  useEffect(() => {
    const map = entries.current;
    const dets = detectors.current;
    return () => {
      for (const e of map.values()) destroyEntry(e);
      map.clear();
      for (const d of dets.values()) d.stop();
      dets.clear();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden
      style={{ position: "fixed", left: -10000, top: 0, width: 8, height: 8, overflow: "hidden" }}
    />
  );
}
