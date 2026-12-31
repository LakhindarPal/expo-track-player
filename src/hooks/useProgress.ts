import { useSyncExternalStore } from "react";

import type { Progress } from "../types";

import { store } from "../state/store";

/** Returns the active track's playback `position`, `buffered` position, and `duration` in seconds. */
export function useProgress(): Progress {
  return useSyncExternalStore(
    store.subscribeProgress,
    store.getProgressSnapshot,
    store.getProgressSnapshot,
  );
}
