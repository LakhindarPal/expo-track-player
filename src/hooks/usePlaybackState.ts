import { useSyncExternalStore } from "react";

import type { PlaybackState } from "../types";

import { store } from "../state/store";

/** Returns the current {@link PlaybackState} (`"idle"`, `"ready"`, `"buffering"`, `"ended"`, or `"error"`). */
export function usePlaybackState(): PlaybackState {
  return useSyncExternalStore(
    store.subscribe,
    store.getPlaybackStateSnapshot,
    store.getPlaybackStateSnapshot,
  );
}
