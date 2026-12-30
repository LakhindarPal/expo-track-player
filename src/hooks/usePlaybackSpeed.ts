import { useSyncExternalStore } from "react";

import { store } from "../state/store";

/** Returns the current playback rate in `[0.1, 2.0]`. */
export function usePlaybackSpeed(): number {
  return useSyncExternalStore(
    store.subscribe,
    store.getPlaybackSpeedSnapshot,
    store.getPlaybackSpeedSnapshot,
  );
}
