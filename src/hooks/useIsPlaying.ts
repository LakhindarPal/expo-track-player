import { useSyncExternalStore } from "react";

import { store } from "../state/store";

/** Returns `true` while audio is actively playing. */
export function useIsPlaying(): boolean {
  return useSyncExternalStore(
    store.subscribe,
    store.getIsPlayingSnapshot,
    store.getIsPlayingSnapshot,
  );
}
