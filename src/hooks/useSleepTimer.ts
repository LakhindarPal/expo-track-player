import { useMemo, useSyncExternalStore } from "react";

import type { SleepTimerState } from "../types";

import { store } from "../state/store";

const tickListeners = new Set<() => void>();
let tickInterval: ReturnType<typeof setInterval> | null = null;
let tickNow = Date.now();

const noopSubscribe = () => () => {};

function subscribeTick(listener: () => void): () => void {
  tickListeners.add(listener);
  if (tickInterval === null) {
    tickNow = Date.now();
    tickInterval = setInterval(() => {
      tickNow = Date.now();
      tickListeners.forEach((cb) => cb());
    }, 1000);
  }
  return () => {
    tickListeners.delete(listener);
    if (tickListeners.size === 0 && tickInterval !== null) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
  };
}

function getTickSnapshot(): number {
  return tickListeners.size > 0 ? tickNow : Date.now();
}

export function useSleepTimer(): SleepTimerState | null {
  const timer = useSyncExternalStore(
    store.subscribe,
    store.getSleepTimerSnapshot,
    store.getSleepTimerSnapshot,
  );
  const durationEnd = timer?.mode === "duration" ? timer.endTimestamp : null;
  const remainingTracks = timer?.mode === "tracks" ? timer.remainingTracks : null;

  const now = useSyncExternalStore(
    durationEnd !== null ? subscribeTick : noopSubscribe,
    getTickSnapshot,
    getTickSnapshot,
  );

  return useMemo<SleepTimerState | null>(() => {
    if (durationEnd !== null) {
      return {
        mode: "duration",
        remainingSeconds: Math.max(0, Math.ceil((durationEnd - now) / 1000)),
      };
    }
    if (remainingTracks !== null) {
      return {
        mode: "tracks",
        remainingTracks,
      };
    }
    return null;
  }, [durationEnd, remainingTracks, now]);
}
