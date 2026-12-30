import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useShuffleMode(): boolean {
  return useSyncExternalStore(
    store.subscribe,
    store.getShuffleModeSnapshot,
    store.getShuffleModeSnapshot,
  );
}
