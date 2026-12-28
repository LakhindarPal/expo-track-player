import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useActualQueue() {
  return useSyncExternalStore(store.subscribe, store.getQueueSnapshot, store.getQueueSnapshot);
}
