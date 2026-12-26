import { useEffect, useState } from "react";
import { isLiveComp, LIVE_COMPS, draftForLive } from "../../electron/state/mediaStore.js";

/**
 * Subscribe to the shared media/stage state broadcast by the main process.
 * Returns null until the first state arrives.
 */
export function useMediaState() {
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!window.mediaApi) return;
    const apply = (s) => {
      setMediaBase(s?.mediaBase, s?.mediaToken);
      setState(s);
    };
    let unsubscribe;
    window.mediaApi.getState().then(apply);
    unsubscribe = window.mediaApi.onState(apply);
    return () => unsubscribe?.();
  }, []);

  return state;
}

export function mediaApi() {
  return window.mediaApi;
}

let mediaBase = "";
let mediaToken = "";
export function setMediaBase(base, token = "") {
  mediaBase = base || "";
  mediaToken = token || "";
}

/** Absolute URL for a media file path served by the main-process server. */
export function mediaUrl(path) {
  if (!path) return "";
  const token = mediaToken ? `&token=${encodeURIComponent(mediaToken)}` : "";
  return `${mediaBase}/media?path=${encodeURIComponent(path)}${token}`;
}

/** Layers that actually render something on the stage. */
export function hasVisualContent(comp) {
  return (comp?.layers || []).some(
    (l) => l.visible && !l.previewOff && ["image", "video", "text", "camera", "crowd", "ppt"].includes(l.type)
  );
}

export const STAGE_W = 1920;
export const STAGE_H = 1080;

// Shot-model helpers (pure functions, safe to bundle for renderer)
export {
  flatLayer,
  activeShot,
  MEDIA_COMPS,
  LIVE_COMPS,
  DRAFT_COMPS,
  DRAFT_FOR_LIVE,
  draftForLive,
  isLiveComp,
  isDraftComp,
} from "../../electron/state/mediaStore.js";

export const COMP_LABELS = {
  preview: "Preview",
  streamPreview: "Stream Preview",
  localLive: "Local Live",
  streamLive: "Stream Live",
};

/** True when an output is switched to media AND has a visible layer. */
export function programOnAir(state, program = "localLive") {
  return !!(
    state?.programs?.[program] &&
    (state?.[program]?.layers || []).some((l) => l.visible !== false)
  );
}

/**
 * Session output toggles (mediaStore.state.outputs — never persisted):
 * a live output set to false is removed from the workspace for this
 * session. The composition itself is untouched.
 */
export function outputEnabled(state, comp) {
  if (!isLiveComp(comp)) return false;
  return state?.outputs?.[comp] !== false;
}

/** Live outputs enabled this session, in LIVE_COMPS order. */
export function enabledLiveComps(state) {
  return LIVE_COMPS.filter((c) => outputEnabled(state, c));
}

/** True while streamLive mirrors localLive (streamSource "local"). */
export function streamMirrorsLocal(state) {
  return state?.streamSource === "local";
}

/**
 * Draft feeding a live output. In stream-mirror mode streamLive has no
 * independent deck — it follows localLive, so its draft is `preview`.
 */
export function draftForLiveOutput(state, comp) {
  if (comp === "streamLive" && streamMirrorsLocal(state)) return "preview";
  return draftForLive(comp);
}

/**
 * Toggle the Verses ↔ Media program source on EVERY enabled live output
 * (Local Live, Stream Live, or both). Used by the global programToggle key
 * so the broadcast hotkey flips the stream together with the local screens.
 * Switching to media seeds any empty live deck from its own draft
 * (preview → localLive, streamPreview → streamLive; mirror mode uses one
 * take) and mirror mode applies the program flag to both outputs at once.
 */
export function toggleProgramSource(state, api) {
  if (!api) return;
  const comps = enabledLiveComps(state);
  if (comps.length === 0) return;
  const anyOnMedia = comps.some((c) => programOnAir(state, c));
  const nextOn = !anyOnMedia;
  if (nextOn) {
    for (const comp of comps) {
      const liveEmpty = !(state?.[comp]?.layers || []).length;
      const draft = draftForLiveOutput(state, comp);
      if (liveEmpty && (state?.[draft]?.layers || []).length) api.take(comp);
    }
  }
  if (streamMirrorsLocal(state)) {
    api.setProgramActive("localLive", nextOn);
  } else {
    for (const comp of comps) api.setProgramActive(comp, nextOn);
  }
}

/**
 * Resolve displayProgram to an actual live comp for the physical displays.
 * "selected" follows liveTarget — the output being edited in the workspace.
 * Falls back to an enabled output when the resolved one is disabled.
 */
export function displayProgramComp(state) {
  const dp = state?.displayProgram;
  let comp = "localLive";
  if (dp === "streamLive") comp = "streamLive";
  else if (dp === "selected") {
    comp = state?.liveTarget === "streamLive" ? "streamLive" : "localLive";
  }
  if (!outputEnabled(state, comp)) {
    comp = enabledLiveComps(state)[0] || "localLive";
  }
  return comp;
}
