import { store } from "../state/store";
import { PlaybackState, RepeatMode, Track } from "../types";

describe("TrackPlayerStore Unit & Stress Tests", () => {
  beforeEach(() => {
    store.reset();
  });

  test("initial state defaults", () => {
    expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Idle);
    expect(store.getIsPlayingSnapshot()).toBe(false);
    expect(store.getProgressSnapshot()).toEqual({ position: 0, buffered: 0, duration: 0 });
    expect(store.getNowPlayingSnapshot()).toBe(-1);
    expect(store.getQueueSnapshot()).toEqual([]);
    expect(store.getPlaybackOrderSnapshot()).toEqual([]);
    expect(store.getVolumeSnapshot()).toBe(1.0);
    expect(store.getPlaybackSpeedSnapshot()).toBe(1.0);
    expect(store.getShuffleModeSnapshot()).toBe(false);
    expect(store.getRepeatModeSnapshot()).toBe(RepeatMode.None);
    expect(store.getSleepTimerSnapshot()).toBeNull();
  });

  test("subscriber receives notifications on state updates", () => {
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);

    store.updatePlaybackState(PlaybackState.Ready);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Ready);

    store.updatePlaybackState(PlaybackState.Ready);
    expect(listener).toHaveBeenCalledTimes(1);

    store.updateIsPlaying(true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getIsPlayingSnapshot()).toBe(true);

    unsubscribe();
    store.updatePlaybackState(PlaybackState.Ended);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  test("updateQueue ignores redundant empty->empty updates", () => {
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);

    store.updateQueue([], []);
    expect(listener).toHaveBeenCalledTimes(0);

    store.updateQueue([{ id: "1", uri: "a.mp3" }], [0]);
    expect(listener).toHaveBeenCalledTimes(1);

    store.updateQueue([], []);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });

  test("reset restores default state and preserves subscribers", () => {
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);

    store.updatePlaybackState(PlaybackState.Ready);
    store.updateQueue([{ id: "1", uri: "" }], [0]);

    store.reset();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Idle);
    expect(store.getQueueSnapshot()).toEqual([]);

    unsubscribe();
  });

  test("listener throwing error does not break other subscribers", () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const faulty = jest.fn(() => {
      throw new Error("boom");
    });
    const good = jest.fn();

    const u1 = store.subscribe(faulty);
    const u2 = store.subscribe(good);

    expect(() => store.updatePlaybackState(PlaybackState.Buffering)).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);

    u1();
    u2();
    consoleErrorSpy.mockRestore();
  });

  test("sanitizes progress, volume, speed, nowPlaying, and sleepTimer", () => {
    store.updateProgress(NaN, -50, Infinity);
    expect(store.getProgressSnapshot()).toEqual({ position: 0, buffered: 0, duration: 0 });

    store.updateVolume(-2.5);
    expect(store.getVolumeSnapshot()).toBe(0.0);
    store.updateVolume(5.0);
    expect(store.getVolumeSnapshot()).toBe(1.0);
    store.updateVolume(NaN);
    expect(store.getVolumeSnapshot()).toBe(1.0);

    store.updatePlaybackSpeed(-1);
    expect(store.getPlaybackSpeedSnapshot()).toBe(0.1);
    store.updatePlaybackSpeed(10);
    expect(store.getPlaybackSpeedSnapshot()).toBe(2.0);
    store.updatePlaybackSpeed(NaN);
    expect(store.getPlaybackSpeedSnapshot()).toBe(1.0);

    store.updateNowPlaying(3.5);
    expect(store.getNowPlayingSnapshot()).toBe(-1);

    store.updateSleepTimer({ mode: "duration", endTimestamp: -10 });
    expect(store.getSleepTimerSnapshot()).toBeNull();
    store.updateSleepTimer({ mode: "tracks", remainingTracks: 0 });
    expect(store.getSleepTimerSnapshot()).toBeNull();
    store.updateSleepTimer({ mode: "tracks", remainingTracks: 2.9 });
    expect(store.getSleepTimerSnapshot()).toEqual({ mode: "tracks", remainingTracks: 2 });

    // Deduplicates equal values
    const listener = jest.fn();
    const unsub = store.subscribe(listener);
    store.updateSleepTimer({ mode: "tracks", remainingTracks: 2 });
    expect(listener).not.toHaveBeenCalled();
    store.updateSleepTimer({ mode: "duration", endTimestamp: 5000 });
    store.updateSleepTimer({ mode: "duration", endTimestamp: 5000 });
    expect(listener).toHaveBeenCalledTimes(1);
    store.updateSleepTimer(null);
    store.updateSleepTimer(null);
    expect(listener).toHaveBeenCalledTimes(2);
    unsub();

    store.updateQueue(null as unknown as Track[]);
    expect(store.getQueueSnapshot()).toEqual([]);
  });

  test("supports RepeatMode.Autoplay", () => {
    store.updateRepeatMode(RepeatMode.Autoplay);
    expect(store.getRepeatModeSnapshot()).toBe(RepeatMode.Autoplay);
  });

  test("updateQueue updates queue, order, and nowPlaying atomically and resets on empty queue", () => {
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);

    store.updateActiveMetadata({ title: "Ignored" });
    expect(store.getActiveMetadataSnapshot()).toBeNull();

    store.updateQueue(
      [
        { id: "1", uri: "a.mp3" },
        { id: "2", uri: "b.mp3" },
        { id: "3", uri: "c.mp3" },
      ],
      [0, 1, 2],
      2,
    );
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getNowPlayingSnapshot()).toBe(2);

    store.updateActiveMetadata({ title: "Live Override" });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getActiveMetadataSnapshot()).toEqual({ title: "Live Override" });

    // Preserved when clearMetadata=false (e.g. reason "moved")
    store.updateNowPlaying(1, false);
    expect(store.getNowPlayingSnapshot()).toBe(1);
    expect(store.getActiveMetadataSnapshot()).toEqual({ title: "Live Override" });

    // Cleared on normal track change
    store.updateNowPlaying(0, true);
    expect(store.getActiveMetadataSnapshot()).toBeNull();

    // Emptying queue resets nowPlaying and activeMetadata in a single notification
    store.updateActiveMetadata({ title: "Temp" });
    listener.mockClear();
    store.updateQueue([], [], -1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getNowPlayingSnapshot()).toBe(-1);
    expect(store.getActiveMetadataSnapshot()).toBeNull();

    unsubscribe();
  });

  test("caches derived nowPlaying view and effective playbackOrder snapshots", () => {
    const emptyNow = store.getNowPlayingViewSnapshot();
    expect(emptyNow).toEqual({ index: -1, track: null });
    expect(store.getNowPlayingViewSnapshot()).toBe(emptyNow);
    expect(store.getEffectivePlaybackOrderSnapshot()).toEqual([]);

    const tracks: Track[] = [
      { id: "1", uri: "1.mp3", title: "One" },
      { id: "2", uri: "2.mp3", title: "Two" },
    ];
    store.updateQueue(tracks, [1, 0], 1);

    const view1 = store.getNowPlayingViewSnapshot();
    expect(view1).toEqual({ index: 1, track: tracks[1] });
    // Unrelated progress change keeps cached view reference
    store.updateProgress(10, 20, 100);
    expect(store.getNowPlayingViewSnapshot()).toBe(view1);

    // Metadata overlay produces new view without mutating queue
    store.updateActiveMetadata({ title: "Live Two" });
    const view2 = store.getNowPlayingViewSnapshot();
    expect(view2).not.toBe(view1);
    expect(view2.track?.title).toBe("Live Two");
    expect(store.getQueueSnapshot()[1].title).toBe("Two");

    // Sequential order cached when shuffle is off; playbackOrder returned when shuffle is on
    const seq1 = store.getEffectivePlaybackOrderSnapshot();
    expect(seq1).toEqual([0, 1]);
    expect(store.getEffectivePlaybackOrderSnapshot()).toBe(seq1);

    store.updateShuffleMode(true);
    expect(store.getEffectivePlaybackOrderSnapshot()).toEqual([1, 0]);
  });
});
