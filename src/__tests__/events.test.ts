import { _resetSetupStateForTesting, TrackPlayer } from "../ExpoTrackPlayer";
import ExpoTrackPlayerModule from "../ExpoTrackPlayerModule";
import { store } from "../state/store";
import { Event, PlaybackState, RepeatMode } from "../types";
import {
  INTERNAL_AUTOPLAY_TRACK_CHANGED,
  INTERNAL_AUTOPLAY_TRACK_REQUESTED,
  INTERNAL_ICY_METADATA_RECEIVED,
  INTERNAL_IS_PLAYING_CHANGED,
  INTERNAL_METADATA_CHANGED,
  INTERNAL_PLAYBACK_ENDED,
  INTERNAL_PLAYBACK_ERROR,
  INTERNAL_PLAYBACK_SPEED_CHANGED,
  INTERNAL_PROGRESS_UPDATE,
  INTERNAL_QUEUE_CHANGED,
  INTERNAL_REMOTE_BACKWARD,
  INTERNAL_REMOTE_FAVORITE,
  INTERNAL_REMOTE_FORWARD,
  INTERNAL_REMOTE_NEXT,
  INTERNAL_REMOTE_PAUSE,
  INTERNAL_REMOTE_PLAY,
  INTERNAL_REMOTE_PREVIOUS,
  INTERNAL_REMOTE_SEEK,
  INTERNAL_REMOTE_STOP,
  INTERNAL_REPEAT_MODE_CHANGED,
  INTERNAL_SHUFFLE_MODE_CHANGED,
  INTERNAL_SLEEP_TIMER_CHANGED,
  INTERNAL_SLEEP_TIMER_COMPLETE,
  INTERNAL_STATE_CHANGED,
  INTERNAL_TRACK_CHANGED,
  INTERNAL_VOLUME_CHANGED,
} from "../types/events";

jest.mock("../ExpoTrackPlayerModule", () => ({
  setup: jest.fn().mockResolvedValue(undefined),
  addListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
  play: jest.fn(),
  pause: jest.fn(),
  next: jest.fn(),
  previous: jest.fn(),
  seekTo: jest.fn(),
  stop: jest.fn(),
  setVolume: jest.fn(),
  setRepeatMode: jest.fn(),
  setRemoteControls: jest.fn(),
  setPlaybackSpeed: jest.fn(),
  setShuffleMode: jest.fn(),
  addTracks: jest.fn(),
  addTrack: jest.fn(),
  insertTracks: jest.fn(),
  insertTrack: jest.fn(),
  removeTrack: jest.fn(),
  removeTracks: jest.fn(),
  replaceTrack: jest.fn(),
  replaceTracks: jest.fn(),
  moveTrack: jest.fn(),
  reshuffle: jest.fn(),
  skipTo: jest.fn(),
  setQueue: jest.fn(),
  clearQueue: jest.fn(),
  updateMetadata: jest.fn(),
  setSleepTimer: jest.fn(),
  setSleepTimerTracks: jest.fn(),
  clearSleepTimer: jest.fn(),
  setBrowseTree: jest.fn(),
  setAutoplayTrack: jest.fn(),
  setTrackSourceListenerEnabled: jest.fn(),
  resolveTrackSource: jest.fn(),
}));

describe("Events & Native Subscriptions Unit Tests", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    store.reset();
    _resetSetupStateForTesting();
    await TrackPlayer.setup();
  });

  const emitNativeEvent = (eventName: string, payload: unknown) => {
    const calls = (ExpoTrackPlayerModule.addListener as jest.Mock).mock.calls;
    const match = calls.find((c: [string, (payload: unknown) => void]) => c[0] === eventName);
    if (!match || typeof match[1] !== "function") {
      throw new Error(`No native listener registered for event: ${eventName}`);
    }
    match[1](payload);
  };

  test("subscribes and fires PlaybackStateChanged, IsPlayingChanged, and PlaybackError", () => {
    const stateListener = jest.fn();
    const playingListener = jest.fn();
    const errorListener = jest.fn();

    const subState = TrackPlayer.addEventListener(Event.PlaybackStateChanged, stateListener);
    const subPlaying = TrackPlayer.addEventListener(Event.IsPlayingChanged, playingListener);
    const subError = TrackPlayer.addEventListener(Event.PlaybackError, errorListener);

    emitNativeEvent(INTERNAL_STATE_CHANGED, {
      state: PlaybackState.Error,
      error: "Decoder failed",
    });
    expect(stateListener).toHaveBeenCalledWith({
      previousState: PlaybackState.Idle,
      currentState: PlaybackState.Error,
    });
    expect(errorListener).toHaveBeenCalledWith({
      code: "unknown",
      message: "Decoder failed",
      trackIndex: undefined,
      track: undefined,
    });

    emitNativeEvent(INTERNAL_PLAYBACK_ERROR, {
      code: "network",
      message: "HTTP 404",
      trackIndex: 0,
    });
    expect(errorListener).toHaveBeenCalledWith({
      code: "network",
      message: "HTTP 404",
      trackIndex: 0,
      track: undefined,
    });

    emitNativeEvent(INTERNAL_IS_PLAYING_CHANGED, { isPlaying: true });
    expect(playingListener).toHaveBeenCalledWith({ isPlaying: true });
    expect(store.getIsPlayingSnapshot()).toBe(true);

    subState.remove();
    subPlaying.remove();
    subError.remove();
  });

  test("updates progress, volume, playbackSpeed, shuffle, and repeat in store and emits dedicated events", () => {
    const volumeListener = jest.fn();
    const speedListener = jest.fn();
    const shuffleListener = jest.fn();
    const repeatListener = jest.fn();

    const subs = [
      TrackPlayer.addEventListener(Event.VolumeChanged, volumeListener),
      TrackPlayer.addEventListener(Event.PlaybackSpeedChanged, speedListener),
      TrackPlayer.addEventListener(Event.ShuffleModeChanged, shuffleListener),
      TrackPlayer.addEventListener(Event.RepeatModeChanged, repeatListener),
    ];

    emitNativeEvent(INTERNAL_PROGRESS_UPDATE, {
      position: 15,
      duration: 120,
      bufferedPosition: 30,
    });
    expect(store.getProgressSnapshot()).toEqual({ position: 15, duration: 120, buffered: 30 });

    emitNativeEvent(INTERNAL_VOLUME_CHANGED, { volume: 0.4 });
    expect(store.getVolumeSnapshot()).toBe(0.4);
    expect(volumeListener).toHaveBeenLastCalledWith({ previousVolume: 1.0, currentVolume: 0.4 });

    emitNativeEvent(INTERNAL_PLAYBACK_SPEED_CHANGED, { speed: 1.5 });
    expect(store.getPlaybackSpeedSnapshot()).toBe(1.5);
    expect(speedListener).toHaveBeenLastCalledWith({ previousSpeed: 1.0, currentSpeed: 1.5 });

    emitNativeEvent(INTERNAL_SHUFFLE_MODE_CHANGED, {
      isShuffleEnabled: true,
      playbackOrder: [1, 0],
    });
    expect(store.getShuffleModeSnapshot()).toBe(true);
    expect(store.getPlaybackOrderSnapshot()).toEqual([1, 0]);
    expect(shuffleListener).toHaveBeenLastCalledWith({
      previousEnabled: false,
      currentEnabled: true,
    });

    // Redundant shuffle event (e.g. reshuffle while already shuffled) does not re-emit
    emitNativeEvent(INTERNAL_SHUFFLE_MODE_CHANGED, {
      isShuffleEnabled: true,
      playbackOrder: [0, 1],
    });
    expect(shuffleListener).toHaveBeenCalledTimes(1);

    emitNativeEvent(INTERNAL_REPEAT_MODE_CHANGED, { repeatMode: RepeatMode.Autoplay });
    expect(store.getRepeatModeSnapshot()).toBe(RepeatMode.Autoplay);
    expect(repeatListener).toHaveBeenLastCalledWith({
      previousMode: RepeatMode.None,
      currentMode: RepeatMode.Autoplay,
    });
    // Non-optimistic repeat mode + dedupe
    TrackPlayer.setRepeatMode(RepeatMode.Queue);
    expect(store.getRepeatModeSnapshot()).toBe(RepeatMode.Autoplay);
    expect(repeatListener).toHaveBeenCalledTimes(1);
    emitNativeEvent(INTERNAL_REPEAT_MODE_CHANGED, { repeatMode: RepeatMode.Autoplay });
    expect(repeatListener).toHaveBeenCalledTimes(1);

    // Calling setVolume / setPlaybackSpeed does not emit optimistically; waits for native/web event and dedupes
    TrackPlayer.setVolume(0.8);
    expect(volumeListener).toHaveBeenCalledTimes(1);
    expect(store.getVolumeSnapshot()).toBe(0.4);
    emitNativeEvent(INTERNAL_VOLUME_CHANGED, { volume: 0.8 });
    expect(volumeListener).toHaveBeenCalledTimes(2);
    expect(volumeListener).toHaveBeenLastCalledWith({ previousVolume: 0.4, currentVolume: 0.8 });
    emitNativeEvent(INTERNAL_VOLUME_CHANGED, { volume: 0.8 });
    expect(volumeListener).toHaveBeenCalledTimes(2);

    TrackPlayer.setPlaybackSpeed(0.75);
    expect(speedListener).toHaveBeenCalledTimes(1);
    expect(store.getPlaybackSpeedSnapshot()).toBe(1.5);
    emitNativeEvent(INTERNAL_PLAYBACK_SPEED_CHANGED, { speed: 0.75 });
    expect(speedListener).toHaveBeenCalledTimes(2);
    expect(speedListener).toHaveBeenLastCalledWith({ previousSpeed: 1.5, currentSpeed: 0.75 });
    emitNativeEvent(INTERNAL_PLAYBACK_SPEED_CHANGED, { speed: 0.75 });
    expect(speedListener).toHaveBeenCalledTimes(2);

    subs.forEach((s) => s.remove());
  });

  test("dispatches AutoplayTrackRequested with single-use request-scoped setAutoplayTrack", () => {
    const tracks = [
      { id: "1", uri: "https://example.com/1.mp3", title: "One" },
      { id: "2", uri: "https://example.com/2.mp3", title: "Two" },
    ];
    store.updateQueue(tracks, [0, 1]);

    const listener = jest.fn((event) => {
      expect(event.lastTrack).toEqual(tracks[1]);
      expect(event.queue).toEqual(tracks);
      const rec = { id: "3", uri: "https://example.com/3.mp3", title: "Rec" };
      event.setAutoplayTrack(rec);
      // Second call must be ignored
      event.setAutoplayTrack({ id: "4", uri: "https://example.com/4.mp3" });
    });

    const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, listener);
    emitNativeEvent(INTERNAL_AUTOPLAY_TRACK_REQUESTED, { requestId: "req-42", currentIndex: 1 });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(ExpoTrackPlayerModule.setAutoplayTrack).toHaveBeenCalledTimes(1);
    expect(ExpoTrackPlayerModule.setAutoplayTrack).toHaveBeenCalledWith("req-42", {
      id: "3",
      uri: "https://example.com/3.mp3",
      title: "Rec",
    });

    sub.remove();
  });

  test("updates store.autoplayTrack on INTERNAL_AUTOPLAY_TRACK_CHANGED and keeps it intact on stop()", () => {
    const rec = { id: "rec-1", uri: "https://example.com/rec-1.mp3", title: "Recommended" };
    expect(store.getAutoplayTrackSnapshot()).toBeNull();

    emitNativeEvent(INTERNAL_AUTOPLAY_TRACK_CHANGED, { track: rec });
    expect(store.getAutoplayTrackSnapshot()).toEqual(rec);

    // Non-destructive stop() does not clear autoplayTrack in JS store
    TrackPlayer.stop();
    expect(ExpoTrackPlayerModule.stop).toHaveBeenCalledTimes(1);
    expect(store.getAutoplayTrackSnapshot()).toEqual(rec);

    emitNativeEvent(INTERNAL_AUTOPLAY_TRACK_CHANGED, { track: null });
    expect(store.getAutoplayTrackSnapshot()).toBeNull();

    emitNativeEvent(INTERNAL_AUTOPLAY_TRACK_CHANGED, { track: rec });
    emitNativeEvent(INTERNAL_QUEUE_CHANGED, { tracks: [], playbackOrder: [], reason: "clear" });
    emitNativeEvent(INTERNAL_AUTOPLAY_TRACK_CHANGED, { track: null });
    expect(store.getAutoplayTrackSnapshot()).toBeNull();
  });

  test("subscribes and fires TrackChanged, QueueChanged, MetadataChanged, IcyMetadataReceived, PlaybackEnded, SleepTimerTriggered", () => {
    const trackListener = jest.fn();
    const queueListener = jest.fn();
    const metaListener = jest.fn();
    const icyListener = jest.fn();
    const endedListener = jest.fn();
    const timerListener = jest.fn();

    const subs = [
      TrackPlayer.addEventListener(Event.TrackChanged, trackListener),
      TrackPlayer.addEventListener(Event.QueueChanged, queueListener),
      TrackPlayer.addEventListener(Event.MetadataChanged, metaListener),
      TrackPlayer.addEventListener(Event.IcyMetadataReceived, icyListener),
      TrackPlayer.addEventListener(Event.PlaybackEnded, endedListener),
      TrackPlayer.addEventListener(Event.SleepTimerTriggered, timerListener),
    ];

    const tracks = [{ id: "1", uri: "http://example.com/audio.mp3" }];
    emitNativeEvent(INTERNAL_QUEUE_CHANGED, { tracks, playbackOrder: [0], reason: "add" });
    expect(queueListener).toHaveBeenCalledWith({
      queue: tracks,
      playbackOrder: [0],
      reason: "add",
    });

    emitNativeEvent(INTERNAL_TRACK_CHANGED, { track: 0, reason: "skipped-to" });
    expect(trackListener).toHaveBeenCalledWith({
      previousIndex: -1,
      previousTrack: null,
      currentIndex: 0,
      currentTrack: tracks[0],
      reason: "skipped-to",
    });

    emitNativeEvent(INTERNAL_METADATA_CHANGED, { metadata: { title: "Title 1" } });
    expect(metaListener).toHaveBeenCalledWith({ metadata: { title: "Title 1" } });

    emitNativeEvent(INTERNAL_ICY_METADATA_RECEIVED, { title: "Yellow", artist: "Coldplay" });
    expect(icyListener).toHaveBeenCalledWith({ title: "Yellow", artist: "Coldplay" });

    emitNativeEvent(INTERNAL_PLAYBACK_ENDED, { track: 0 });
    expect(endedListener).toHaveBeenCalledWith({ lastIndex: 0, lastTrack: tracks[0] });

    emitNativeEvent(INTERNAL_SLEEP_TIMER_CHANGED, {
      timer: { mode: "tracks", remainingTracks: 2 },
    });
    expect(store.getSleepTimerSnapshot()).toEqual({ mode: "tracks", remainingTracks: 2 });

    emitNativeEvent(INTERNAL_SLEEP_TIMER_COMPLETE, { mode: "tracks" });
    expect(timerListener).toHaveBeenCalledWith({ mode: "tracks" });
    expect(store.getSleepTimerSnapshot()).toBeNull();

    emitNativeEvent(INTERNAL_SLEEP_TIMER_COMPLETE, {});
    expect(timerListener).toHaveBeenLastCalledWith({ mode: "duration" });

    subs.forEach((s) => s.remove());
  });

  test("subscribes and fires all canonical Remote events", () => {
    const handlers = {
      [Event.RemotePlay]: jest.fn(),
      [Event.RemotePause]: jest.fn(),
      [Event.RemoteNext]: jest.fn(),
      [Event.RemotePrevious]: jest.fn(),
      [Event.RemoteSeek]: jest.fn(),
      [Event.RemoteForward]: jest.fn(),
      [Event.RemoteBackward]: jest.fn(),
      [Event.RemoteStop]: jest.fn(),
      [Event.RemoteFavorite]: jest.fn(),
    };

    const subs = Object.entries(handlers).map(([evt, fn]) =>
      TrackPlayer.addEventListener(evt as Event, fn),
    );

    emitNativeEvent(INTERNAL_REMOTE_PLAY, {});
    emitNativeEvent(INTERNAL_REMOTE_PAUSE, {});
    emitNativeEvent(INTERNAL_REMOTE_NEXT, {});
    emitNativeEvent(INTERNAL_REMOTE_PREVIOUS, {});
    emitNativeEvent(INTERNAL_REMOTE_SEEK, { position: 30 });
    emitNativeEvent(INTERNAL_REMOTE_FORWARD, { interval: 15 });
    emitNativeEvent(INTERNAL_REMOTE_BACKWARD, { interval: 10 });
    emitNativeEvent(INTERNAL_REMOTE_STOP, {});
    emitNativeEvent(INTERNAL_REMOTE_FAVORITE, {});

    expect(handlers[Event.RemotePlay]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemotePlay]).toHaveBeenCalledWith(undefined);
    expect(handlers[Event.RemotePause]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemotePause]).toHaveBeenCalledWith(undefined);
    expect(handlers[Event.RemoteNext]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemoteNext]).toHaveBeenCalledWith(undefined);
    expect(handlers[Event.RemotePrevious]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemotePrevious]).toHaveBeenCalledWith(undefined);
    expect(handlers[Event.RemoteSeek]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemoteSeek]).toHaveBeenCalledWith({ position: 30 });
    expect(handlers[Event.RemoteForward]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemoteForward]).toHaveBeenCalledWith({ interval: 15 });
    expect(handlers[Event.RemoteBackward]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemoteBackward]).toHaveBeenCalledWith({ interval: 10 });
    expect(handlers[Event.RemoteStop]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemoteStop]).toHaveBeenCalledWith(undefined);
    expect(handlers[Event.RemoteFavorite]).toHaveBeenCalledTimes(1);
    expect(handlers[Event.RemoteFavorite]).toHaveBeenCalledWith(undefined);

    subs.forEach((s) => s.remove());
  });
});
