import { useSyncExternalStore } from "react";

import type { RepeatMode } from "../types";

import { store } from "../state/store";

/** Returns the active {@link RepeatMode} (`"none"`, `"track"`, `"queue"`, or `"autoplay"`). */
export function useRepeatMode(): RepeatMode {
  return useSyncExternalStore(
    store.subscribe,
    store.getRepeatModeSnapshot,
    store.getRepeatModeSnapshot,
  );
}
