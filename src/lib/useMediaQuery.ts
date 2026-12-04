"use client";
import { useSyncExternalStore } from "react";

/** True while the media query matches. On the server and before hydration it is `false`, so the first render is the small layout. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
