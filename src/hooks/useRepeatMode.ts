import { useSyncExternalStore } from "react";

import type { RepeatMode } from "../types";

import { store } from "../state/store";

export function useRepeatMode(): RepeatMode {
  return useSyncExternalStore(
    store.subscribe,
    store.getRepeatModeSnapshot,
    store.getRepeatModeSnapshot,
  );
}
