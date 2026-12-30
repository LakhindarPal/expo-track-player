import { useSyncExternalStore } from "react";

import { store } from "../state/store";

/** Returns `true` when shuffle playback order is enabled. */
export function useShuffleMode(): boolean {
  return useSyncExternalStore(
    store.subscribe,
    store.getShuffleModeSnapshot,
    store.getShuffleModeSnapshot,
  );
}
