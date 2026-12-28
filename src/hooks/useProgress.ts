import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useProgress() {
  return useSyncExternalStore(
    store.subscribe,
    store.getProgressSnapshot,
    store.getProgressSnapshot,
  );
}
