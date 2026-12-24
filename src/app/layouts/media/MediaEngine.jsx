import { useEffect, useRef } from "react";
import { useMediaState, mediaUrl, flatLayer, isDraftComp } from "../../../shared/media";
import { useStreamState } from "../../../shared/stream";
import * as bus from "./audioBus";
import { BeatDetector } from "./beatDetect";

const COMPS = ["preview", "streamPreview", "localLive", "streamLive"];
const REPORT_MS = 250;
const SEEK_TOLERANCE = 0.6; // engine is the clock master — only real seeks exceed this

const key = (comp, id) => `${comp}:${id}`;
const chanId = (comp, id) => `L:${comp}:${id}`;
const camAudioChan = (comp, id) => `L:${comp}:${id}:audio`;

// Audio-producing shot kinds that capture via getUserMedia (no element clock).
const CAPTURE_KINDS = new Set(["mic", "camAudio"]);

/**
 * Ref-counted getUserMedia cache. Multiple shots/compositions pointing at
 * the same device + processing constraints share ONE MediaStream instead
 * of failing or double-opening the device. The stream's tracks are stopped
 * only when the last user releases it.
 */
const captureCache = new Map(); // capKey -> { stream, promise, users:Set }

function acquireCapture(capKey, constraints) {
  let slot = captureCache.get(capKey);
  if (!slot) {
    slot = { stream: null, promise: null, users: new Set() };
    captureCache.set(capKey, slot);
    slot.promise = navigator.mediaDevices
      .getUserMedia(constraints)
      .then((s) => {
        // If everyone released while the permission prompt was open, don't
        // leave a hot mic running.
        if (slot.users.size === 0) {
          s.getTracks().forEach((t) => t.stop());
          return null;
        }
        slot.stream = s;
        return s;
      })
      .catch(() => null);
  }
  return slot;
}

function releaseCapture(entry) {
  const slot = entry.capSlot;
  if (!slot) return;
  entry.capSlot = null;
  entry.capKey = null;
  slot.users.delete(entry);
  if (slot.users.size === 0) {
    for (const [k, s] of captureCache) {
      if (s === slot) captureCache.delete(k);
    }
    if (slot.stream) slot.stream.getTracks().forEach((t) => t.stop());
    slot.promise?.then((s) => s?.getTracks().forEach((t) => t.stop()));
  }
}

/** Constraints + cache key for a capture entry. */
function captureSpec(kind, layer) {
  if (kind === "mic") {
    return {
      key: JSON.stringify({
        d: layer.deviceId || "",
        ec: layer.echoCancellation !== false,
        ns: layer.noiseSuppression !== false,
        agc: !!layer.autoGainControl,
      }),
      constraints: {
        audio: {
          deviceId: layer.deviceId ? { exact: layer.deviceId } : undefined,
          echoCancellation: layer.echoCancellation !== false,
          noiseSuppression: layer.noiseSuppression !== false,
          autoGainControl: !!layer.autoGainControl,
        },
      },
    };
  }
  // camAudio: camera's embedded-mic substitute — an audio-only capture of
  // the selected input. "default"/empty = system default input.
  const dev = layer.audioDeviceId;
  return {
    key: JSON.stringify({
      d: dev && dev !== "default" ? dev : "default",
      ec: true,
      ns: true,
      agc: false,
    }),
    constraints: {
      audio: {
        deviceId: dev && dev !== "default" ? { exact: dev } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
      },
    },
  };
}

/**
 * Hidden playback engine mounted only in the media control window.
 *
 * - Owns the real playback clocks for all compositions and reports them to
 *   the main process (media:timeBatch), which broadcasts to every renderer.
 * - Audio-capable layers (audio/video files, microphones, camera audio) are
 *   routed through per-source WebAudio channel strips on the program bus —
 *   fader/mute, L/R channel mode, pan, per-source analyser, and a separate
 *   monitor send so monitor/mix-minus only affect what the operator hears.
 * - PREVIEW elements play through the preview scope (monitored only when
 *   preview monitoring is enabled); localLive/streamLive each own an
 *   independent program scope and playback clock.
 * - Microphones are captured per composition (Wirecast source model)
 *   through a shared ref-counted capture cache; camera shots with an audio
 *   input get a channel-only capture entry.
 */
export default function MediaEngine() {
  const state = useMediaState();
  const stateRef = useRef(state);
  const hostRef = useRef(null);
  const entries = useRef(new Map()); // "comp:layerId" -> entry
  const detectors = useRef(new Map()); // scope -> BeatDetector
  const streamState = useStreamState();

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const layerFor = (comp, id) =>
    stateRef.current?.[comp]?.layers?.find((l) => l.id === id);

  const maybePlay = (e) => {
    if (!e.el) return;
    // An ended element with loop enabled must still be (re)started — play()
    // on ended media rewinds to the start and the loop flag keeps it going.
    if (e.el.paused && (!e.el.ended || e.el.loop)) {
      e.el.play().catch(() => {
        e.awaitingGesture = true;
      });
    }
  };

  /** Push the shot's full audio state into its channel strip. */
  const applyChannelParams = (e, layer, rateMuted = false) => {
    bus.applyChannel(e.scope, e.chan, {
      volume: layer.volume ?? 1,
      muted: !!layer.muted || rateMuted,
      pan: layer.pan ?? 0,
      channelMode: layer.channelMode || "stereo",
      monitor: layer.monitor !== false,
      mixMinus: !!layer.mixMinus,
    });
  };

  const applyEntry = (e, layer) => {
    if (CAPTURE_KINDS.has(e.kind)) {
      // (Re)acquire the shared capture when device/processing changes.
      const spec = captureSpec(e.kind, layer);
      if (e.capKey !== spec.key) {
        releaseCapture(e);
        if (navigator.mediaDevices?.getUserMedia) {
          const slot = acquireCapture(spec.key, spec.constraints);
          e.capKey = spec.key;
          e.capSlot = slot;
          slot.users.add(e);
          const attach = (stream) => {
            if (!stream || entries.current.get(key(e.comp, e.layerId)) !== e) return;
            if (e.capSlot !== slot) return;
            e.stream = stream;
            e.srcNode = bus.attachStream(stream, e.chan, e.scope);
            applyChannelParams(e, layer); // strip may be newer than last patch
          };
          if (slot.stream) attach(slot.stream);
          else slot.promise?.then(attach);
        }
      }
      applyChannelParams(e, layer);
      return;
    }
    const el = e.el;
    const src = mediaUrl(layer.media?.path);
    if (src && el.getAttribute("src") !== src) {
      el.src = src;
      e.endedFlag = false;
      e.reportedTime = null; // new source — re-sync to the shared clock
    }
    el.playbackRate = layer.playbackRate ?? 1;
    const pb = layer.playback || {};
    // In/Out points trim the playable range (Wirecast "In Point"/"Out Point").
    // Native el.loop can't express a sub-range, so looping inside [in,out]
    // falls back to the manual wrap in the playing branch below.
    const inPt = Math.max(0, pb.in || 0);
    const outPt = pb.out > 0 ? pb.out : 0;
    const manualRange = inPt > 0 || outPt > 0;
    const looping = !!pb.loop || layer.onEnd === "loop";
    el.loop = looping && !manualRange;
    const dur = Number.isFinite(el.duration) ? el.duration : 0;
    const end = outPt > 0 ? Math.min(outPt, dur || outPt) : dur;
    let target = pb.time || 0;
    if (inPt > 0) target = Math.max(target, inPt);
    if (end > 0) target = Math.min(target, end);
    if (el.readyState >= 1) {
      // Drift correction must compare the shared clock against the last
      // time WE reported — never against live currentTime. pb.time is our
      // own report echoed back through the store, so it always lags
      // currentTime by the IPC+broadcast roundtrip; comparing to
      // currentTime made every state burst (each slide take, each 4 Hz
      // report under load) look like >0.6 s of "drift" and seeked playback
      // backwards — the audible 1-2 s repeat loop. diff > tolerance now
      // means the clock genuinely moved (scrub/pause/play from the UI).
      const basis = e.reportedTime ?? el.currentTime;
      let diff = target - basis;
      if (looping && Number.isFinite(dur) && dur > 0) {
        if (el.loop) {
          diff -= Math.round(diff / dur) * dur;
        } else if (manualRange && end > inPt) {
          // Manual in/out loop wraps end -> in, not dur -> 0.
          const range = end - inPt;
          diff -= Math.round(diff / range) * range;
        }
      }
      if (Math.abs(diff) > SEEK_TOLERANCE) {
        try {
          el.currentTime = target;
          e.reportedTime = target; // don't re-seek until the clock moves again
        } catch {
          /* seek raced with metadata load */
        }
      }
    }
    // Both comps play their own clocks (Wirecast model): preview media runs
    // in the preview monitor so the operator can hear/see it before Take;
    // its audio stays off the speakers until preview monitoring is enabled.
    const wasPlaying = !!e.lastPlaying;
    e.lastPlaying = !!layer.playback?.playing;
    if (layer.playback?.playing) {
      // In/Out enforcement while running: wrap at the out point, stop at
      // the end of the range, and never run before the in point.
      const atEnd = end > 0 && el.currentTime >= end - 0.08;
      if (atEnd && !looping) {
        if (!wasPlaying) {
          // Play pressed while parked at the out point — restart the range
          // (otherwise play() would just resume into the end check forever).
          try {
            el.currentTime = inPt;
          } catch {
            /* seek raced with metadata load */
          }
        } else {
          e.awaitingGesture = false;
          if (!el.paused) el.pause();
        }
      } else if (atEnd && looping) {
        try {
          el.currentTime = inPt;
        } catch {
          /* seek raced with metadata load */
        }
      } else if (inPt > 0 && el.currentTime < inPt - 0.05) {
        try {
          el.currentTime = inPt;
        } catch {
          /* seek raced with metadata load */
        }
      }
      maybePlay(e);
    } else {
      e.awaitingGesture = false;
      if (!el.paused) el.pause();
    }
    if (e.bus) {
      // Wirecast rule: draft audio is silent at playback speeds other
      // than 1x (varispeed would chipmunk it).
      const rateMuted = isDraftComp(e.comp) && (layer.playbackRate ?? 1) !== 1;
      applyChannelParams(e, layer, rateMuted);
    } else if (!isDraftComp(e.comp)) {
      // Fallback when WebAudio routing failed: direct element output
      el.muted = !!layer.muted;
      el.volume = Math.max(0, Math.min(1, layer.volume ?? 1));
    }
  };

  const reportNow = () => {
    const updates = [];
    const st = stateRef.current;
    for (const e of entries.current.values()) {
      if (!e.el) continue;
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
      // "Ended" covers both native end-of-file and the manual out point of
      // an in/out range (or onEnd "hold"/"remove" at the range end).
      const outPt = pb?.out > 0 ? pb.out : 0;
      const end = outPt > 0 ? Math.min(outPt, dur || outPt) : dur;
      const looping = !!pb?.loop || layer.onEnd === "loop";
      const ended =
        !!e.el.ended ||
        (!looping && end > 0 && (e.el.currentTime || 0) >= end - 0.08);
      const t = e.el.currentTime || 0;
      e.reportedTime = t; // drift checks compare the store clock to THIS
      updates.push({
        comp: e.comp,
        layerId: e.layerId,
        time: t,
        duration: Number.isFinite(e.el.duration) ? e.el.duration : 0,
        ended,
      });
    }
    if (updates.length) window.mediaApi?.timeBatch?.(updates);
  };

  const createEntry = (comp, layer, host) => {
    const id = layer.id;
    const isCamAudio = layer.type === "camera";
    const entry = {
      comp,
      scope: comp,
      layerId: id,
      chan: isCamAudio ? camAudioChan(comp, id) : chanId(comp, id),
      kind: layer.type === "mic" ? "mic" : isCamAudio ? "camAudio" : layer.type,
      el: null,
      bus: false,
      srcNode: null,
      stream: null,
      capKey: null,
      capSlot: null,
      endedFlag: false,
      awaitingGesture: false,
      lastPlaying: false,
      reportedTime: null, // last time value this entry pushed to the store
    };

    if (CAPTURE_KINDS.has(entry.kind)) {
      // Capture is (re)acquired lazily in applyEntry so constraint changes
      // reopen only the affected stream.
      return entry;
    }

    const onMediaEvent = () => {
      entry.endedFlag = !!entry.el?.ended;
      reportNow();
    };

    const el = document.createElement(layer.type === "video" ? "video" : "audio");
    el.crossOrigin = "anonymous";
    el.preload = "auto";
    el.playsInline = true;
    el.style.cssText = "position:fixed;left:-10000px;top:0;width:8px;height:8px;opacity:0;pointer-events:none;";
    host.appendChild(el);
    entry.el = el;

    // WebAudio path for both comps: element -> channel strip -> scope bus.
    // Live outputs feed their own program buses; preview feeds the preview bus.
    // el.muted/volume stay neutral; the strip's fader owns loudness.
    el.muted = false;
    el.volume = 1;
    entry.srcNode = bus.attachElement(el, entry.chan, entry.scope);
    entry.bus = !!entry.srcNode;
    if (!entry.bus && !isDraftComp(comp)) {
      // CORS fallback — element outputs directly
      el.muted = !!layer.muted;
      el.volume = layer.volume ?? 1;
    } else if (!entry.bus) {
      el.muted = true; // draft fallback stays a silent clock
    }

    for (const ev of ["play", "pause", "seeked", "ended"]) {
      el.addEventListener(ev, onMediaEvent);
    }
    return entry;
  };

  const destroyEntry = (entry) => {
    releaseCapture(entry);
    try {
      entry.srcNode?.disconnect();
    } catch {
      /* already disconnected */
    }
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
      // Both drafts always run as drafts; each live output runs only while
      // its own program-source flag is on media — switching an output to
      // Verses tears down that output's clocks/audio without touching the
      // other compositions.
      const compOnAir =
        comp === "preview" || comp === "streamPreview" || !!state.programs?.[comp];
      if (compOnAir) {
        for (const l of layers) {
          const f = flatLayer(l);
          if (!f) continue;
          // Hidden/cleared layers are off air — no clock, no audio, no meter.
          if (f.visible === false || f.previewOff) continue;
          if ((f.type === "video" || f.type === "audio") && f.media?.path) {
            want.set(key(comp, l.id), f);
          } else if (f.type === "mic") {
            want.set(key(comp, l.id), f); // captured per composition
          } else if (f.type === "camera" && f.audioDeviceId) {
            want.set(key(comp, l.id), f); // channel-only camera audio
          }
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
    for (const scope of COMPS) {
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

  // Program stream tap: while a "program"-source stream is up, feed the
  // processed streamLive master (post-EQ/reverb) to ffmpeg's audio stdin. The tap
  // is gated on stats.videoStarted — the main process sets it when the
  // first video frame reaches ffmpeg — so the first audio sample is
  // captured within ~one quantum of the first frame and A/V stay aligned
  // (raw PCM carries no timestamps; each input's start normalizes to 0).
  // Testcard keeps its synthetic tone instead.
  useEffect(() => {
    const active =
      !!streamState &&
      ["connecting", "live", "reconnecting"].includes(streamState.state) &&
      streamState.settings?.source === "program" &&
      !!streamState.stats?.videoStarted &&
      !!state?.programs?.streamLive;
    bus.setStreamTap(active, "streamLive");
  }, [streamState, state?.programs?.streamLive]);

  // Recording receives a second independent master tap over recording:audio.
  // It follows the currently selected display program without re-routing the
  // stream tap or changing any composition state.
  useEffect(() => {
    const api = window.recordingApi;
    if (!api) return undefined;
    const unsubscribe = api.onStatus((recording) => {
      const active =
        recording.state === "recording" &&
        recording.audioAvailable === true &&
        !!recording.audioScope;
      bus.setRecordingTap(active, recording.audioScope || "localLive");
    });
    return () => {
      unsubscribe?.();
      bus.setRecordingTap(false);
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    const map = entries.current;
    const dets = detectors.current;
    return () => {
      bus.setStreamTap(false);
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
