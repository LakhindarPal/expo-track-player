import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function usePlaybackSpeed(): number {
  return useSyncExternalStore(
    store.subscribe,
    store.getPlaybackSpeedSnapshot,
    store.getPlaybackSpeedSnapshot,
  );
}
