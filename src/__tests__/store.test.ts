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
    expect(store.getActiveMetadataSnapshot()).toBeNull();
    expect(store.getAutoplayTrackSnapshot()).toBeNull();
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
    const progressListener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    const unsubProgress = store.subscribeProgress(progressListener);

    store.updatePlaybackState(PlaybackState.Ready);
    store.updateQueue([{ id: "1", uri: "" }], [0]);
    store.updateProgress(12, 24, 60);
    store.updateActiveMetadata({ title: "Override" });
    store.updateAutoplayTrack({ id: "auto", uri: "auto.mp3" });
    listener.mockClear();
    progressListener.mockClear();

    store.reset();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(progressListener).toHaveBeenCalledTimes(1);
    expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Idle);
    expect(store.getQueueSnapshot()).toEqual([]);
    expect(store.getProgressSnapshot()).toEqual({ position: 0, buffered: 0, duration: 0 });
    expect(store.getActiveMetadataSnapshot()).toBeNull();
    expect(store.getAutoplayTrackSnapshot()).toBeNull();

    // Subscriber still fires after reset
    store.updatePlaybackState(PlaybackState.Buffering);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    unsubProgress();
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
    store.updateVolume(0.4);
    store.updateVolume(NaN);
    expect(store.getVolumeSnapshot()).toBe(1.0);

    store.updatePlaybackSpeed(-1);
    expect(store.getPlaybackSpeedSnapshot()).toBe(0.1);
    store.updatePlaybackSpeed(10);
    expect(store.getPlaybackSpeedSnapshot()).toBe(2.0);
    store.updatePlaybackSpeed(1.5);
    store.updatePlaybackSpeed(NaN);
    expect(store.getPlaybackSpeedSnapshot()).toBe(1.0);

    store.updateNowPlaying(2);
    store.updateNowPlaying(3.5);
    expect(store.getNowPlayingSnapshot()).toBe(-1);

    store.updateSleepTimer({ mode: "tracks", remainingTracks: 5 });
    store.updateSleepTimer({ mode: "duration", endTimestamp: -10 });
    expect(store.getSleepTimerSnapshot()).toBeNull();
    store.updateSleepTimer({ mode: "tracks", remainingTracks: 5 });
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

    store.updateQueue([{ id: "1", uri: "a.mp3" }], [0], 0);
    store.updateQueue(null as unknown as Track[]);
    expect(store.getQueueSnapshot()).toEqual([]);
  });

  test("supports RepeatMode.Autoplay with listener deduplication", () => {
    const listener = jest.fn();
    const unsub = store.subscribe(listener);
    store.updateRepeatMode(RepeatMode.Autoplay);
    store.updateRepeatMode(RepeatMode.Autoplay);
    expect(store.getRepeatModeSnapshot()).toBe(RepeatMode.Autoplay);
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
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

  test("updateProgress only notifies subscribeProgress listeners, not general store subscribers", () => {
    const general = jest.fn();
    const progress = jest.fn();
    const unsubGeneral = store.subscribe(general);
    const unsubProgress = store.subscribeProgress(progress);

    store.updateProgress(5, 15, 60);
    expect(progress).toHaveBeenCalledTimes(1);
    expect(general).not.toHaveBeenCalled();

    store.updateVolume(0.5);
    expect(general).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenCalledTimes(1);

    unsubGeneral();
    unsubProgress();
  });

  test("resetForStop, updateActiveMetadata, and updateQueue guards handle no-op and index-change cases", () => {
    const general = jest.fn();
    const progress = jest.fn();
    const unsubGeneral = store.subscribe(general);
    const unsubProgress = store.subscribeProgress(progress);

    // Already idle & empty: resetForStop is a no-op
    store.resetForStop();
    expect(general).not.toHaveBeenCalled();
    expect(progress).not.toHaveBeenCalled();

    // Dirty progress & queue: resetForStop clears both and notifies both listener sets
    store.updateQueue(
      [
        { id: "a", uri: "a.mp3" },
        { id: "b", uri: "b.mp3" },
      ],
      [0, 1],
      0,
    );
    store.updateProgress(12, 24, 60);
    store.updateActiveMetadata({ title: "Override A", artist: "Artist A" });
    general.mockClear();
    progress.mockClear();

    // Identical merged metadata does not notify
    store.updateActiveMetadata({ title: "Override A", artist: "Artist A" });
    expect(general).not.toHaveBeenCalled();

    // Toggling isFavorite alone MUST notify and preserve other fields
    store.updateActiveMetadata({ isFavorite: true });
    expect(general).toHaveBeenCalledTimes(1);
    expect(store.getActiveMetadataSnapshot()).toEqual({
      title: "Override A",
      artist: "Artist A",
      isFavorite: true,
    });
    general.mockClear();
    store.updateActiveMetadata({ isFavorite: true });
    expect(general).not.toHaveBeenCalled();
    store.updateActiveMetadata({ isFavorite: false });
    expect(general).toHaveBeenCalledTimes(1);
    expect(store.getActiveMetadataSnapshot()?.isFavorite).toBe(false);
    general.mockClear();

    // Changing currentIndex via updateQueue clears activeMetadata
    store.updateQueue(
      [
        { id: "a", uri: "a.mp3" },
        { id: "b", uri: "b.mp3" },
      ],
      [0, 1],
      1,
    );
    expect(store.getActiveMetadataSnapshot()).toBeNull();
    expect(general).toHaveBeenCalledTimes(1);

    // Emptying queue with dirty progress notifies progress listeners too
    general.mockClear();
    progress.mockClear();
    store.updateQueue([], [], -1);
    expect(general).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenCalledTimes(1);
    expect(store.getProgressSnapshot()).toEqual({ position: 0, buffered: 0, duration: 0 });

    // Dirty state + dirty progress: resetForStop clears both and notifies both listener sets
    store.updateQueue([{ id: "x", uri: "x.mp3" }], [0], 0);
    store.updateIsPlaying(true);
    store.updatePlaybackState(PlaybackState.Ready);
    store.updateProgress(15, 30, 90);
    general.mockClear();
    progress.mockClear();
    store.resetForStop();
    expect(general).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenCalledTimes(1);
    expect(store.getQueueSnapshot()).toEqual([]);
    expect(store.getIsPlayingSnapshot()).toBe(false);
    expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Idle);
    expect(store.getProgressSnapshot()).toEqual({ position: 0, buffered: 0, duration: 0 });

    // resetForStop with only state dirty (progress already 0) notifies only general listeners
    store.updateIsPlaying(true);
    general.mockClear();
    progress.mockClear();
    store.resetForStop();
    expect(general).toHaveBeenCalledTimes(1);
    expect(progress).not.toHaveBeenCalled();

    unsubGeneral();
    unsubProgress();
  });

  test("isolates errors in progress and sleep-timer tick listeners and clears tick interval on reset", () => {
    jest.useFakeTimers();
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const clearIntervalSpy = jest.spyOn(globalThis, "clearInterval");
    try {
      const badProgress = jest.fn(() => {
        throw new Error("progress boom");
      });
      const goodProgress = jest.fn();
      const unsubBadP = store.subscribeProgress(badProgress);
      const unsubGoodP = store.subscribeProgress(goodProgress);
      expect(() => store.updateProgress(1, 2, 10)).not.toThrow();
      expect(badProgress).toHaveBeenCalledTimes(1);
      expect(goodProgress).toHaveBeenCalledTimes(1);
      unsubBadP();
      unsubGoodP();

      const badTick = jest.fn(() => {
        throw new Error("tick boom");
      });
      const goodTick = jest.fn();
      store.subscribeSleepTimerTick(badTick);
      store.subscribeSleepTimerTick(goodTick);
      jest.advanceTimersByTime(1_000);
      expect(badTick).toHaveBeenCalledTimes(1);
      expect(goodTick).toHaveBeenCalledTimes(1);

      // reset() clears active sleep timer tick interval and removes tick listeners
      clearIntervalSpy.mockClear();
      store.reset();
      expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(2_000);
      expect(goodTick).toHaveBeenCalledTimes(1);
    } finally {
      clearIntervalSpy.mockRestore();
      consoleErrorSpy.mockRestore();
      jest.useRealTimers();
    }
  });
});
