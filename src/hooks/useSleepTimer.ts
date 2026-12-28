import { useEffect, useState, useSyncExternalStore } from "react";

import { store } from "../state/store";

export function useSleepTimer(): number {
  const targetTime = useSyncExternalStore(
    store.subscribe,
    store.getSleepTimerEndSnapshot,
    store.getSleepTimerEndSnapshot,
  );
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (targetTime === null) {
      return;
    }
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [targetTime]);

  if (targetTime === null) {
    return -1;
  }
  return Math.max(0, (targetTime - now) / 1000);
}
