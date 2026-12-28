import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useRepeatMode() {
  return useSyncExternalStore(
    store.subscribe,
    store.getRepeatModeSnapshot,
    store.getRepeatModeSnapshot,
  );
}
