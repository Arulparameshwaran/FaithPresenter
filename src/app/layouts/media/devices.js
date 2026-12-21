import { useCallback, useEffect, useState } from "react";

/**
 * Shared media-device enumeration for the Shot Editor.
 *
 * Permission is NEVER requested on mount — Chromium only fills in device
 * labels after a getUserMedia grant, so labels may arrive empty until the
 * user explicitly hits refresh (which performs one throwaway capture and
 * stops its tracks immediately). `devicechange` keeps the list live.
 */
export function useMediaDevices(kind) {
  // kind: "audio" | "video"
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(false);

  const enumerate = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices?.enumerateDevices?.();
      const want = kind === "video" ? "videoinput" : "audioinput";
      setDevices((all || []).filter((d) => d.kind === want));
    } catch {
      /* no media devices */
    }
  }, [kind]);

  useEffect(() => {
    // Defer so setState never runs synchronously inside the effect body.
    const id = setTimeout(enumerate, 0);
    navigator.mediaDevices?.addEventListener?.("devicechange", enumerate);
    return () => {
      clearTimeout(id);
      navigator.mediaDevices?.removeEventListener?.("devicechange", enumerate);
    };
  }, [enumerate]);

  // Explicit user action: grant permission once (labels unlock) then re-list.
  const requestLabels = useCallback(async () => {
    setLoading(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: kind === "video",
        audio: kind === "audio",
      });
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      /* denied — labels stay generic, list still works by deviceId */
    }
    await enumerate();
    setLoading(false);
  }, [kind, enumerate]);

  const refresh = useCallback(async () => {
    setLoading(true);
    await enumerate();
    setLoading(false);
  }, [enumerate]);

  return { devices, loading, refresh, requestLabels };
}

export function deviceLabel(d, i, kind) {
  return d.label || `${kind === "video" ? "Camera" : "Microphone"} ${i + 1}`;
}
