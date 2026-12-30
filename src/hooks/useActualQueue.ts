import { useSyncExternalStore } from "react";

import type { Track } from "../types";

import { store } from "../state/store";

export function useActualQueue(): Track[] {
  return useSyncExternalStore(store.subscribe, store.getQueueSnapshot, store.getQueueSnapshot);
}
