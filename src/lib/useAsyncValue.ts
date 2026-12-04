"use client";

import { useEffect, useState } from "react";

/**
 * Runs an async loader and keeps its latest value. State is set only after the awaited work finishes,
 * never synchronously inside the effect. Pass a new `reloadKey` to load again.
 */
export function useAsyncValue<T>(loader: () => Promise<T>, reloadKey: number = 0): { value: T | undefined; loaded: boolean } {
  const [state, setState] = useState<{ value: T | undefined; loaded: boolean }>({ value: undefined, loaded: false });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const value = await loader();
      if (!cancelled) setState({ value, loaded: true });
    })();
    return () => {
      cancelled = true;
    };
  }, [loader, reloadKey]);

  return state;
}
