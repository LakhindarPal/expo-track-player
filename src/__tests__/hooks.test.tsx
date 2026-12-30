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

    await act(async () => {
      store.updateQueue(
        [
          { id: "1", uri: "http://example.com/a.mp3" },
          { id: "2", uri: "http://example.com/b.mp3" },
        ],
        [0, 1],
      );
    });

    expect(result.current).toHaveLength(2);
  });

  test("usePlaybackOrder reflects order when shuffled and sequential when not", async () => {
    const { result } = await renderHook(() => usePlaybackOrder());
    expect(result.current).toEqual([]);

    await act(async () => {
      store.updateShuffleMode(true);
      store.updatePlaybackOrder([1, 0]);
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

  test("useSleepTimer returns -1 when inactive and stops interval cleanly", async () => {
    const { result } = await renderHook(() => useSleepTimer());
    expect(result.current).toBe(-1);

    const futureTime = Date.now() + 60000;
    await act(async () => {
      store.updateSleepTimer(futureTime);
    });
    expect(result.current).toBeGreaterThan(0);

    await act(async () => {
      store.updateSleepTimer(null);
    });
    expect(result.current).toBe(-1);
  });

  test("useSleepTimer ticks countdown on interval and clears on unmount", async () => {
    jest.useFakeTimers();
    const base = Date.now();
    jest.setSystemTime(base);
    store.updateSleepTimer(base + 5000);

    const { result, unmount } = await renderHook(() => useSleepTimer());
    expect(result.current).toBe(5);

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(result.current).toBe(3);

    await unmount();
    jest.useRealTimers();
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
