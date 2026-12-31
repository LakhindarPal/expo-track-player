import { renderHook, act } from "@testing-library/react-native";

import {
  usePlaybackState,
  useIsPlaying,
  useProgress,
  useNowPlaying,
  useActualQueue,
  usePlaybackOrder,
  useVolume,
  usePlaybackSpeed,
  useShuffleMode,
  useRepeatMode,
  useSleepTimer,
  useAutoplayTrack,
} from "../hooks";
import { store } from "../state/store";
import { PlaybackState, RepeatMode } from "../types";

describe("React Hooks Unit Tests (RNTL v14)", () => {
  beforeEach(() => {
    store.reset();
  });

  test("usePlaybackState reflects store PlaybackState changes", async () => {
    const { result } = await renderHook(() => usePlaybackState());
    expect(result.current).toBe(PlaybackState.Idle);

    await act(async () => {
      store.updatePlaybackState(PlaybackState.Ready);
    });

    expect(result.current).toBe(PlaybackState.Ready);
  });

  test("useIsPlaying reflects store isPlaying changes", async () => {
    const { result } = await renderHook(() => useIsPlaying());
    expect(result.current).toBe(false);

    await act(async () => {
      store.updateIsPlaying(true);
    });

    expect(result.current).toBe(true);
  });

  test("useProgress reflects position, duration, and buffered values", async () => {
    const { result } = await renderHook(() => useProgress());
    expect(result.current).toEqual({ position: 0, buffered: 0, duration: 0 });

    await act(async () => {
      store.updateProgress(10, 25, 100);
    });

    expect(result.current).toEqual({ position: 10, buffered: 25, duration: 100 });
  });

  test("useNowPlaying reflects active track and memoizes reference", async () => {
    const { result, rerender } = await renderHook(() => useNowPlaying());
    const initial = result.current;
    expect(initial).toEqual({ index: -1, track: null });

    await rerender({});
    expect(result.current).toBe(initial);

    const tracks = [{ id: "1", uri: "http://example.com/audio.mp3", title: "Song A" }];
    await act(async () => {
      store.updateQueue(tracks, [0]);
      store.updateNowPlaying(0);
    });

    expect(result.current.index).toBe(0);
    expect(result.current.track?.title).toBe("Song A");

    // Unrelated updates preserve memoized reference
    const stableRef = result.current;
    await act(async () => {
      store.updateVolume(0.5);
      store.updateProgress(5, 10, 60);
    });
    expect(result.current).toBe(stableRef);

    // activeMetadata overlays useNowPlaying().track without mutating queue entries
    await act(async () => {
      store.updateActiveMetadata({ title: "Live Song A", artist: "DJ" });
    });
    expect(result.current.track?.title).toBe("Live Song A");
    expect(result.current.track?.artist).toBe("DJ");
    expect(store.getQueueSnapshot()[0].title).toBe("Song A");

    // Preserved on moved shift, cleared on track change
    await act(async () => {
      store.updateNowPlaying(0, false);
    });
    expect(result.current.track?.title).toBe("Live Song A");

    await act(async () => {
      store.updateNowPlaying(0, true);
    });
    expect(result.current.track?.title).toBe("Song A");
  });

  test("useActualQueue reflects track queue list", async () => {
    const { result } = await renderHook(() => useActualQueue());
    expect(result.current).toEqual([]);

    const queue = [
      { id: "1", uri: "http://example.com/a.mp3" },
      { id: "2", uri: "http://example.com/b.mp3" },
    ];
    await act(async () => {
      store.updateQueue(queue, [0, 1]);
    });

    expect(result.current).toEqual(queue);
  });

  test("usePlaybackOrder reflects order when shuffled and sequential when not", async () => {
    const { result } = await renderHook(() => usePlaybackOrder());
    expect(result.current).toEqual([]);

    await act(async () => {
      store.updateQueue(
        [
          { id: "1", uri: "u1" },
          { id: "2", uri: "u2" },
        ],
        [1, 0],
      );
      store.updateShuffleMode(true);
    });
    expect(result.current).toEqual([1, 0]);

    await act(async () => {
      store.updateQueue(
        [
          { id: "1", uri: "u1" },
          { id: "2", uri: "u2" },
          { id: "3", uri: "u3" },
        ],
        [2, 0, 1],
      );
      store.updateShuffleMode(false);
    });
    expect(result.current).toEqual([0, 1, 2]);
  });

  test("useVolume and usePlaybackSpeed reflect store changes", async () => {
    const { result: volResult } = await renderHook(() => useVolume());
    const { result: spdResult } = await renderHook(() => usePlaybackSpeed());
    expect(volResult.current).toBe(1);
    expect(spdResult.current).toBe(1);

    await act(async () => {
      store.updateVolume(0.5);
      store.updatePlaybackSpeed(1.25);
    });

    expect(volResult.current).toBe(0.5);
    expect(spdResult.current).toBe(1.25);
  });

  test("useShuffleMode and useRepeatMode reflect store changes", async () => {
    const { result: shuffle } = await renderHook(() => useShuffleMode());
    const { result: repeat } = await renderHook(() => useRepeatMode());
    expect(shuffle.current).toBe(false);
    expect(repeat.current).toBe(RepeatMode.None);

    await act(async () => {
      store.updateShuffleMode(true);
      store.updateRepeatMode(RepeatMode.Autoplay);
    });

    expect(shuffle.current).toBe(true);
    expect(repeat.current).toBe(RepeatMode.Autoplay);
  });

  test("useSleepTimer returns null when inactive, ticks duration with Math.ceil, and holds tracks without interval", async () => {
    jest.useFakeTimers();
    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");
    try {
      const base = 1_000_000;
      jest.setSystemTime(base);
      const { result, unmount } = await renderHook(() => useSleepTimer());
      expect(result.current).toBeNull();

      await act(async () => {
        store.updateSleepTimer({ mode: "tracks", remainingTracks: 3 });
      });
      expect(result.current).toEqual({ mode: "tracks", remainingTracks: 3 });
      expect(setIntervalSpy).not.toHaveBeenCalled();

      await act(async () => {
        store.updateSleepTimer({ mode: "duration", endTimestamp: base + 4_200 });
      });
      expect(result.current).toEqual({ mode: "duration", remainingSeconds: 5 });
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        store.updateSleepTimer(null);
      });
      expect(result.current).toBeNull();
      await unmount();
    } finally {
      setIntervalSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  test("useSleepTimer ticks duration countdown on interval and clears on unmount", async () => {
    jest.useFakeTimers();
    const clearIntervalSpy = jest.spyOn(globalThis, "clearInterval");
    try {
      const base = Date.now();
      jest.setSystemTime(base);
      store.updateSleepTimer({ mode: "duration", endTimestamp: base + 4200 });

      const { result, unmount } = await renderHook(() => useSleepTimer());
      expect(result.current).toEqual({ mode: "duration", remainingSeconds: 5 });

      await act(async () => {
        jest.advanceTimersByTime(2000);
      });
      expect(result.current).toEqual({ mode: "duration", remainingSeconds: 3 });

      await act(async () => {
        jest.advanceTimersByTime(10000);
      });
      expect(result.current).toEqual({ mode: "duration", remainingSeconds: 0 });

      await unmount();
      expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearIntervalSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  test("useSleepTimer shows fresh remainingSeconds immediately when started after idle time", async () => {
    jest.useFakeTimers();
    try {
      const t0 = 1_000_000;
      jest.setSystemTime(t0);
      store.reset();

      const { result, unmount } = await renderHook(() => useSleepTimer());
      expect(result.current).toBeNull();

      // Advance wall clock while idle (no timer active), then start a 10s duration timer
      jest.setSystemTime(t0 + 30_000);
      await act(async () => {
        store.updateSleepTimer({ mode: "duration", endTimestamp: t0 + 40_000 });
      });
      expect(result.current).toEqual({ mode: "duration", remainingSeconds: 10 });

      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  test("useSleepTimer shares one store ticker across concurrent consumers and stops on tracks mode or full unmount", async () => {
    jest.useFakeTimers();
    const setIntervalSpy = jest.spyOn(globalThis, "setInterval");
    const clearIntervalSpy = jest.spyOn(globalThis, "clearInterval");
    try {
      const base = 2_000_000;
      jest.setSystemTime(base);
      store.reset();
      store.updateSleepTimer({ mode: "duration", endTimestamp: base + 5_000 });

      const c1 = await renderHook(() => useSleepTimer());
      const c2 = await renderHook(() => useSleepTimer());
      expect(c1.result.current).toEqual({ mode: "duration", remainingSeconds: 5 });
      expect(c2.result.current).toEqual({ mode: "duration", remainingSeconds: 5 });
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      expect(clearIntervalSpy).toHaveBeenCalledTimes(0);

      // Unmounting first consumer keeps ticker alive for the second
      await c1.unmount();
      expect(clearIntervalSpy).toHaveBeenCalledTimes(0);
      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(c2.result.current).toEqual({ mode: "duration", remainingSeconds: 3 });

      // Switching from duration to tracks stops the ticker immediately
      await act(async () => {
        store.updateSleepTimer({ mode: "tracks", remainingTracks: 2 });
      });
      expect(c2.result.current).toEqual({ mode: "tracks", remainingTracks: 2 });
      expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

      // Restarting duration re-attaches ticker; unmounting last consumer clears it
      await act(async () => {
        store.updateSleepTimer({ mode: "duration", endTimestamp: Date.now() + 4_000 });
      });
      expect(setIntervalSpy).toHaveBeenCalledTimes(2);
      await c2.unmount();
      expect(clearIntervalSpy).toHaveBeenCalledTimes(2);
    } finally {
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  test("useAutoplayTrack reflects preloaded autoplay track and clears to null", async () => {
    const { result } = await renderHook(() => useAutoplayTrack());
    expect(result.current).toBeNull();

    const rec = { id: "auto-1", uri: "https://example.com/auto-1.mp3", title: "Up Next" };
    await act(async () => {
      store.updateAutoplayTrack(rec);
    });
    expect(result.current).toEqual(rec);

    await act(async () => {
      store.updateAutoplayTrack(null);
    });
    expect(result.current).toBeNull();
  });
});
