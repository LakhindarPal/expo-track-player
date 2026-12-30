import { useSyncExternalStore } from "react";

import type { NowPlaying } from "../types";

import { store } from "../state/store";

/** Returns the active track's canonical queue `index` and merged `track` (including live metadata overrides). */
export function useNowPlaying(): NowPlaying {
  return useSyncExternalStore(
    store.subscribe,
    store.getNowPlayingViewSnapshot,
    store.getNowPlayingViewSnapshot,
  );
}
