import { useEffect, useState } from "react";

/**
 * Subscribe to the shared media/stage state broadcast by the main process.
 * Returns null until the first state arrives.
 */
export function useMediaState() {
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!window.mediaApi) return;
    const apply = (s) => {
      setMediaBase(s?.mediaBase);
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
export function setMediaBase(base) {
  mediaBase = base || "";
}

/** Absolute URL for a media file path served by the main-process server. */
export function mediaUrl(path) {
  if (!path) return "";
  return `${mediaBase}/media?path=${encodeURIComponent(path)}`;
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
export { flatLayer, activeShot } from "../../electron/state/mediaStore.js";
