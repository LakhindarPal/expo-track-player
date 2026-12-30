import { useSyncExternalStore } from "react";

import { store } from "../state/store";

/** Returns the current player output volume in `[0, 1]`. */
export function useVolume(): number {
  return useSyncExternalStore(store.subscribe, store.getVolumeSnapshot, store.getVolumeSnapshot);
}
