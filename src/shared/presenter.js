import { useEffect, useState } from "react";

/**
 * Subscribe to the shared presentation state broadcast by the main process.
 * Returns null until the first state arrives.
 */
export function usePresenterState() {
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!window.presenter) return;
    let unsubscribe;
    window.presenter.getState().then(setState);
    unsubscribe = window.presenter.onState(setState);
    return () => unsubscribe?.();
  }, []);

  return state;
}

export function presenter() {
  return window.presenter;
}
