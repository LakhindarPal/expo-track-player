import { useSyncExternalStore, useMemo } from "react";

import { store } from "../state/store";

export function usePlaybackOrder(): number[] {
  const playbackOrder = useSyncExternalStore(
    store.subscribe,
    store.getPlaybackOrderSnapshot,
    store.getPlaybackOrderSnapshot,
  );
  const queue = useSyncExternalStore(
    store.subscribe,
    store.getQueueSnapshot,
    store.getQueueSnapshot,
  );
  const isShuffle = useSyncExternalStore(
    store.subscribe,
    store.getShuffleModeSnapshot,
    store.getShuffleModeSnapshot,
  );

  return useMemo(() => {
    if (isShuffle) {
      return playbackOrder;
    }
    return Array.from({ length: queue.length }, (_, i) => i);
  }, [isShuffle, playbackOrder, queue.length]);
}
