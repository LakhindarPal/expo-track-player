import { useSyncExternalStore } from "react";

import type { PlaybackState } from "../types";

import { store } from "../state/store";

export function usePlaybackState(): PlaybackState {
  return useSyncExternalStore(
    store.subscribe,
    store.getPlaybackStateSnapshot,
    store.getPlaybackStateSnapshot,
  );
}
