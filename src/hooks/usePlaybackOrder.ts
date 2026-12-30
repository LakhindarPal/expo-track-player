import { useSyncExternalStore } from "react";

import { store } from "../state/store";

/** Returns the effective playback order of canonical queue indices (shuffled when enabled, else `[0..n-1]`). */
export function usePlaybackOrder(): number[] {
  return useSyncExternalStore(
    store.subscribe,
    store.getEffectivePlaybackOrderSnapshot,
    store.getEffectivePlaybackOrderSnapshot,
  );
}
