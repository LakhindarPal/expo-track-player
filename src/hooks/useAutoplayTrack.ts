import { useSyncExternalStore } from "react";

import type { Track } from "../types";

import { store } from "../state/store";

export function useAutoplayTrack(): Track | null {
  return useSyncExternalStore(
    store.subscribe,
    store.getAutoplayTrackSnapshot,
    store.getAutoplayTrackSnapshot,
  );
}
