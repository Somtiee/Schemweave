"use client";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { nextStep, parseTourState, previousStep, serializeTourState, skipTour, startTour, TOUR_KEY, type TourState } from "./steps";

const EVENT = "schemweave:tour";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/** What this page last wrote. It is used only when the browser stores nothing, so the tour still works until a reload. */
let remembered: string | null = null;

const read = (): string | null => {
  try {
    return window.localStorage.getItem(TOUR_KEY) ?? remembered;
  } catch {
    return remembered;
  }
};

/**
 * The tour state, shared by every component that shows or controls the tour. It is kept in this browser only. When the
 * browser refuses storage the tour still works for the open page and is simply not remembered.
 */
export function useTour() {
  const saved = useSyncExternalStore(subscribe, read, () => null);
  const state = useMemo(() => parseTourState(saved), [saved]);

  const write = useCallback((next: TourState) => {
    remembered = serializeTourState(next);
    try {
      window.localStorage.setItem(TOUR_KEY, remembered);
    } catch {
      // Storage is blocked: the tour keeps working from memory and is forgotten on reload.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return {
    state,
    start: useCallback(() => write(startTour()), [write]),
    next: useCallback(() => state && write(nextStep(state)), [state, write]),
    back: useCallback(() => state && write(previousStep(state)), [state, write]),
    skip: useCallback(() => write(skipTour(state)), [state, write]),
  };
}
