import { useEffect, useState } from "react";

/**
 * Subscribe to the main-process stream status broadcast. Returns null until
 * the first status arrives. The payload never contains the stream key —
 * only a masked hint.
 */
export function useStreamState() {
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!window.streamApi) return;
    let unsubscribe;
    window.streamApi.getStatus().then(setState).catch(() => {});
    unsubscribe = window.streamApi.onStatus(setState);
    return () => unsubscribe?.();
  }, []);

  return state;
}

export function streamApi() {
  return window.streamApi;
}
