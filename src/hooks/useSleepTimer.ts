import { useMemo, useSyncExternalStore } from "react";

import type { SleepTimerState } from "../types";

import { store } from "../state/store";

const noopSubscribe = () => () => {};

/**
 * Returns the active {@link SleepTimerState}, or `null` when no timer is armed.
 * Duration timers tick every second via a shared store interval; track timers hold without polling.
 */
export function useSleepTimer(): SleepTimerState | null {
  const timer = useSyncExternalStore(
    store.subscribe,
    store.getSleepTimerSnapshot,
    store.getSleepTimerSnapshot,
  );
  const durationEnd = timer?.mode === "duration" ? timer.endTimestamp : null;
  const remainingTracks = timer?.mode === "tracks" ? timer.remainingTracks : null;

  const now = useSyncExternalStore(
    durationEnd !== null ? store.subscribeSleepTimerTick : noopSubscribe,
    store.getSleepTimerNowSnapshot,
    store.getSleepTimerNowSnapshot,
  );

  const remainingSeconds =
    durationEnd !== null ? Math.max(0, Math.ceil((durationEnd - now) / 1000)) : null;

  return useMemo<SleepTimerState | null>(() => {
    if (remainingSeconds !== null) {
      return {
        mode: "duration",
        remainingSeconds,
      };
    }
    if (remainingTracks !== null) {
      return {
        mode: "tracks",
        remainingTracks,
      };
    }
    return null;
  }, [remainingSeconds, remainingTracks]);
}
