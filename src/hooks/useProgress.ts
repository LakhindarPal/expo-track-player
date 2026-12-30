import { useSyncExternalStore } from "react";

import type { Progress } from "../types";

import { store } from "../state/store";

export function useProgress(): Progress {
  return useSyncExternalStore(
    store.subscribe,
    store.getProgressSnapshot,
    store.getProgressSnapshot,
  );
}
