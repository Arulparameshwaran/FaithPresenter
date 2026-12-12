import { useEffect, useRef } from "react";
import { useMediaState, mediaUrl, flatLayer } from "../../../shared/media";
import * as bus from "./audioBus";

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

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const layerFor = (comp, id) =>
    stateRef.current?.[comp]?.layers?.find((l) => l.id === id);

  const maybePlay = (e) => {
    if (e.kind === "mic" || !e.el) return;
    if (e.el.paused && !e.el.ended) {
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
    const target = layer.playback?.time || 0;
    if (el.readyState >= 1 && Math.abs(el.currentTime - target) > SEEK_TOLERANCE) {
      try {
        el.currentTime = target;
      } catch {
        /* seek raced with metadata load */
      }
    }
    if (layer.playback?.playing) {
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
      if (!pb?.playing) continue;
      const ended = !!(e.endedFlag || e.el.ended);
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
      if (entry.endedFlag || entry.el?.ended) entry.endedFlag = true;
      else entry.endedFlag = false;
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

  // Cleanup on unmount
  useEffect(() => {
    const map = entries.current;
    return () => {
      for (const e of map.values()) destroyEntry(e);
      map.clear();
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
