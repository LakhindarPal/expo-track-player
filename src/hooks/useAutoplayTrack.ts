import { useSyncExternalStore } from "react";

import type { Track } from "../types";

import { store } from "../state/store";

/**
 * Returns the preloaded upcoming track queued by `RepeatMode.Autoplay`, or `null`
 * when none is preloaded or the preload has been invalidated.
 */
export function useAutoplayTrack(): Track | null {
  return useSyncExternalStore(
    store.subscribe,
    store.getAutoplayTrackSnapshot,
    store.getAutoplayTrackSnapshot,
  );
}
