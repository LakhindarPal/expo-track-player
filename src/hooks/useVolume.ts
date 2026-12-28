import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useVolume() {
  return useSyncExternalStore(store.subscribe, store.getVolumeSnapshot, store.getVolumeSnapshot);
}
