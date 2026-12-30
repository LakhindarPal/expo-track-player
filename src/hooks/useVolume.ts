import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useVolume(): number {
  return useSyncExternalStore(store.subscribe, store.getVolumeSnapshot, store.getVolumeSnapshot);
}
