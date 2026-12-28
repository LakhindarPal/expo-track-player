import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useShuffleMode() {
  return useSyncExternalStore(
    store.subscribe,
    store.getShuffleModeSnapshot,
    store.getShuffleModeSnapshot,
  );
}
