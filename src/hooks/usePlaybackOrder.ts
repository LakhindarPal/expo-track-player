import { useSyncExternalStore } from "react";

import { store } from "../state/store";

export function usePlaybackOrder(): number[] {
  return useSyncExternalStore(
    store.subscribe,
    store.getEffectivePlaybackOrderSnapshot,
    store.getEffectivePlaybackOrderSnapshot,
  );
}
