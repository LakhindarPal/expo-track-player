import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useIsPlaying(): boolean {
  return useSyncExternalStore(
    store.subscribe,
    store.getIsPlayingSnapshot,
    store.getIsPlayingSnapshot,
  );
}
