import { useSyncExternalStore } from "react";

import type { NowPlaying } from "../types";

import { store } from "../state/store";

export function useNowPlaying(): NowPlaying {
  return useSyncExternalStore(
    store.subscribe,
    store.getNowPlayingViewSnapshot,
    store.getNowPlayingViewSnapshot,
  );
}
