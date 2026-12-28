import { useMemo, useSyncExternalStore } from "react";

import type { NowPlaying } from "../types";

import { store } from "../state/store";

const EMPTY_NOW_PLAYING: NowPlaying = { index: -1, track: null };

export function useNowPlaying(): NowPlaying {
  const currentIndex = useSyncExternalStore(
    store.subscribe,
    store.getNowPlayingSnapshot,
    store.getNowPlayingSnapshot,
  );
  const queue = useSyncExternalStore(
    store.subscribe,
    store.getQueueSnapshot,
    store.getQueueSnapshot,
  );
  const currentTrack = currentIndex >= 0 && queue.length > 0 ? (queue[currentIndex] ?? null) : null;

  return useMemo<NowPlaying>(() => {
    if (currentIndex < 0 || !queue.length) {
      return EMPTY_NOW_PLAYING;
    }
    return { index: currentIndex, track: currentTrack };
  }, [currentIndex, currentTrack, queue.length]);
}
