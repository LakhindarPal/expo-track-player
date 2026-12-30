import { useSyncExternalStore } from "react";

import type { Track } from "../types";

import { store } from "../state/store";

/** Returns the logical queue in canonical insertion order (unaffected by shuffle). */
export function useActualQueue(): Track[] {
  return useSyncExternalStore(store.subscribe, store.getQueueSnapshot, store.getQueueSnapshot);
}
