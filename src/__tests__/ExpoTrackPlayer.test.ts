import { _resetSetupStateForTesting, TrackPlayer } from "../ExpoTrackPlayer";
import ExpoTrackPlayerModule from "../ExpoTrackPlayerModule";
import { store } from "../state/store";
import { Event, PlaybackState, RepeatMode } from "../types";
import {
  INTERNAL_AUTOPLAY_TRACK_REQUESTED,
  INTERNAL_QUEUE_CHANGED,
  INTERNAL_STATE_CHANGED,
  INTERNAL_TRACK_CHANGED,
  INTERNAL_TRACK_SOURCE_REQUESTED,
} from "../types/events";

jest.mock("../ExpoTrackPlayerModule", () => ({
  setup: jest.fn().mockResolvedValue(undefined),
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
  addListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
}));

describe("TrackPlayer API Detailed Methods & Edge Cases Unit Tests", () => {
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    (ExpoTrackPlayerModule.addListener as jest.Mock).mockReturnValue({ remove: jest.fn() });
    store.reset();
    _resetSetupStateForTesting();
    consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  test("does not expose internal bridge methods or isPlaying publicly on TrackPlayer", () => {
    expect("setAutoplayTrack" in TrackPlayer).toBe(false);
    expect("isPlaying" in TrackPlayer).toBe(false);
  });

  test("setup() initializes native module once and skips duplicate setup calls", async () => {
    await TrackPlayer.setup({ contentType: "speech" });
    expect(ExpoTrackPlayerModule.setup).toHaveBeenCalledWith({
      contentType: "speech",
    });

    await TrackPlayer.setup({ contentType: "music" });
    expect(ExpoTrackPlayerModule.setup).toHaveBeenCalledTimes(1);
  });

  test("setup() reuses pending native setup promise", async () => {
    const resolveSetup = jest.fn();
    const pending = new Promise<void>((resolve) => {
      resolveSetup.mockImplementation(() => resolve());
    });
    (ExpoTrackPlayerModule.setup as jest.Mock).mockReturnValueOnce(pending);

    const promiseA = TrackPlayer.setup({ contentType: "music" });
    const promiseB = TrackPlayer.setup({ contentType: "music" });

    expect(ExpoTrackPlayerModule.setup).toHaveBeenCalledTimes(1);
    resolveSetup();
    await expect(promiseA).resolves.toBeUndefined();
    await expect(promiseB).resolves.toBeUndefined();
  });

  test("setup() removes native subscriptions, throws on failure, and allows retry", async () => {
    const removeFns: jest.Mock[] = [];
    (ExpoTrackPlayerModule.addListener as jest.Mock).mockImplementation(() => {
      const remove = jest.fn();
      removeFns.push(remove);
      return { remove };
    });
    const error = new Error("Native setup failed");
    (ExpoTrackPlayerModule.setup as jest.Mock).mockRejectedValueOnce(error);
    await expect(TrackPlayer.setup({})).rejects.toThrow("Native setup failed");
    expect(removeFns.length).toBeGreaterThan(0);
    for (const remove of removeFns) {
      expect(remove).toHaveBeenCalledTimes(1);
    }

    (ExpoTrackPlayerModule.setup as jest.Mock).mockResolvedValueOnce(undefined);
    await expect(TrackPlayer.setup({ contentType: "music" })).resolves.toBeUndefined();
    expect(ExpoTrackPlayerModule.setup).toHaveBeenCalledTimes(2);
  });

  test("play(), pause(), next(), previous() invoke native methods", () => {
    TrackPlayer.play();
    expect(ExpoTrackPlayerModule.play).toHaveBeenCalled();

    TrackPlayer.pause();
    expect(ExpoTrackPlayerModule.pause).toHaveBeenCalled();

    TrackPlayer.next();
    expect(ExpoTrackPlayerModule.next).toHaveBeenCalled();

    TrackPlayer.previous();
    expect(ExpoTrackPlayerModule.previous).toHaveBeenCalled();
  });

  test("seekTo() handles valid numbers and warns on non-finite/invalid input", () => {
    TrackPlayer.seekTo(45.5);
    expect(ExpoTrackPlayerModule.seekTo).toHaveBeenCalledWith(45.5);

    TrackPlayer.seekTo(-10);
    expect(ExpoTrackPlayerModule.seekTo).toHaveBeenCalledWith(0);

    TrackPlayer.seekTo(NaN);
    TrackPlayer.seekTo(Infinity);
    TrackPlayer.seekTo(-Infinity);
    expect(ExpoTrackPlayerModule.seekTo).toHaveBeenCalledTimes(2);
    expect(consoleWarnSpy).toHaveBeenCalledWith("[expo-track-player] Invalid seek position:", NaN);
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid seek position:",
      Infinity,
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid seek position:",
      -Infinity,
    );
  });

  test("stop() delegates to native stop without resetting JS store state", () => {
    store.updateNowPlaying(2);
    store.updateIsPlaying(true);
    store.updateQueue([{ id: "1", uri: "a.mp3" }], [0]);
    store.updateSleepTimer({ mode: "tracks", remainingTracks: 2 });
    store.updateAutoplayTrack({ id: "auto", uri: "auto.mp3" });

    TrackPlayer.stop();

    expect(ExpoTrackPlayerModule.stop).toHaveBeenCalledTimes(1);
    // Non-destructive stop(): JS store stays driven by native/web events; queue & sleep timer kept.
    expect(store.getNowPlayingSnapshot()).toBe(2);
    expect(store.getIsPlayingSnapshot()).toBe(true);
    expect(store.getQueueSnapshot()).toEqual([{ id: "1", uri: "a.mp3" }]);
    expect(store.getSleepTimerSnapshot()).toEqual({ mode: "tracks", remainingTracks: 2 });
    expect(store.getAutoplayTrackSnapshot()).toEqual({ id: "auto", uri: "auto.mp3" });
  });

  test("setVolume() clamps valid values, defers store update to native event, and warns on invalid inputs", () => {
    TrackPlayer.setVolume(0.8);
    expect(ExpoTrackPlayerModule.setVolume).toHaveBeenCalledWith(0.8);
    expect(store.getVolumeSnapshot()).toBe(1.0);

    TrackPlayer.setVolume(2.0);
    expect(ExpoTrackPlayerModule.setVolume).toHaveBeenCalledWith(1.0);

    TrackPlayer.setVolume(-0.5);
    expect(ExpoTrackPlayerModule.setVolume).toHaveBeenCalledWith(0.0);

    TrackPlayer.setVolume(NaN);
    TrackPlayer.setVolume(Infinity);
    TrackPlayer.setVolume(-Infinity);
    expect(ExpoTrackPlayerModule.setVolume).toHaveBeenCalledTimes(3);
    expect(consoleWarnSpy).toHaveBeenCalledWith("[expo-track-player] Invalid volume value:", NaN);
  });

  test("setRepeatMode() supports None, Track, Queue, and Autoplay", () => {
    TrackPlayer.setRepeatMode(RepeatMode.Queue);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.Queue);

    TrackPlayer.setRepeatMode(RepeatMode.Track);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.Track);

    TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.Autoplay);

    TrackPlayer.setRepeatMode(RepeatMode.None);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.None);

    TrackPlayer.setRepeatMode("invalid" as never);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.None);
  });

  test("setShuffleMode() passes boolean to native module", () => {
    TrackPlayer.setShuffleMode(true);
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(true);
  });

  test("reshuffle passes valid playback order when queue is present", () => {
    store.updateQueue(
      [
        { id: "1", uri: "https://example.com/audio.mp3", title: "Track 1" },
        { id: "2", uri: "https://example.com/audio2.mp3", title: "Track 2" },
      ],
      [0, 1],
    );

    TrackPlayer.reshuffle([0, 1]);
    expect(ExpoTrackPlayerModule.reshuffle).toHaveBeenCalledWith([0, 1]);
  });

  test("setPlaybackSpeed() clamps valid rates, defers store update to native event, and warns on invalid rates", () => {
    TrackPlayer.setPlaybackSpeed(1.5);
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).toHaveBeenCalledWith(1.5);
    expect(store.getPlaybackSpeedSnapshot()).toBe(1.0);

    TrackPlayer.setPlaybackSpeed(0.05);
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).toHaveBeenCalledWith(0.1);

    TrackPlayer.setPlaybackSpeed(5.0);
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).toHaveBeenCalledWith(2.0);

    TrackPlayer.setPlaybackSpeed(NaN);
    TrackPlayer.setPlaybackSpeed(Infinity);
    TrackPlayer.setPlaybackSpeed(-Infinity);
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).toHaveBeenCalledTimes(3);
    expect(consoleWarnSpy).toHaveBeenCalledWith("[expo-track-player] Invalid playback speed:", NaN);
  });

  test("queue operations use README (index, track) signature for insertTrack/insertTracks", () => {
    const track = { id: "2", uri: "https://example.com/audio2.mp3", title: "Track 2" };
    const tracks = [track];

    TrackPlayer.setQueue(tracks);
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenCalledWith(tracks);

    TrackPlayer.addTrack(track);
    expect(ExpoTrackPlayerModule.addTrack).toHaveBeenCalledWith(track);

    TrackPlayer.addTracks(tracks);
    expect(ExpoTrackPlayerModule.addTracks).toHaveBeenCalledWith(tracks);

    TrackPlayer.insertTrack(1, track);
    expect(ExpoTrackPlayerModule.insertTrack).toHaveBeenCalledWith(1, track);

    TrackPlayer.insertTracks(0, tracks);
    expect(ExpoTrackPlayerModule.insertTracks).toHaveBeenCalledWith(0, tracks);

    TrackPlayer.removeTrack(0);
    expect(ExpoTrackPlayerModule.removeTrack).toHaveBeenCalledWith(0);

    TrackPlayer.removeTracks(0, 1);
    expect(ExpoTrackPlayerModule.removeTracks).toHaveBeenCalledWith(0, 1);

    TrackPlayer.replaceTrack(0, track);
    expect(ExpoTrackPlayerModule.replaceTrack).toHaveBeenCalledWith(0, track);

    TrackPlayer.replaceTracks(0, 1, tracks);
    expect(ExpoTrackPlayerModule.replaceTracks).toHaveBeenCalledWith(0, 1, tracks);

    TrackPlayer.moveTrack(1, 1);
    expect(ExpoTrackPlayerModule.moveTrack).not.toHaveBeenCalled();

    TrackPlayer.moveTrack(0, 1);
    expect(ExpoTrackPlayerModule.moveTrack).toHaveBeenCalledWith(0, 1);

    TrackPlayer.skipTo(1);
    expect(ExpoTrackPlayerModule.skipTo).toHaveBeenCalledWith(1);

    TrackPlayer.clearQueue();
    expect(ExpoTrackPlayerModule.clearQueue).toHaveBeenCalledTimes(1);
  });

  test("queue edge cases warn cleanly", () => {
    const { Asset } = require("expo-asset");
    const origFromModule = Asset.fromModule;
    Asset.fromModule = jest.fn(() => ({ localUri: undefined, uri: undefined }));
    const track = { id: "2", uri: "https://example.com/audio2.mp3", title: "Track 2" };
    const tracks = [track];

    try {
      TrackPlayer.setQueue(null as never);
      expect(ExpoTrackPlayerModule.setQueue).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[expo-track-player] setQueue expected an array of tracks",
      );

      TrackPlayer.addTrack(null as never);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[expo-track-player] addTrack expected a track object",
      );

      TrackPlayer.addTrack({ id: "bad", uri: 123 } as never);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[expo-track-player] addTrack expected a valid track object",
      );
      expect(ExpoTrackPlayerModule.addTrack).not.toHaveBeenCalled();

      TrackPlayer.insertTrack(0, { id: "bad", uri: 123 } as never);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[expo-track-player] insertTrack expected a valid track object",
      );
      expect(ExpoTrackPlayerModule.insertTrack).not.toHaveBeenCalled();

      TrackPlayer.replaceTrack(0, { id: "bad", uri: 123 } as never);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[expo-track-player] replaceTrack expected a valid track object",
      );
      expect(ExpoTrackPlayerModule.replaceTrack).not.toHaveBeenCalled();

      TrackPlayer.replaceTracks(-1, 0, tracks);
      expect(ExpoTrackPlayerModule.replaceTracks).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[expo-track-player] Invalid range parameters for replaceTracks:",
        -1,
        0,
      );

      TrackPlayer.insertTracks(NaN, tracks);
      expect(ExpoTrackPlayerModule.insertTracks).toHaveBeenCalledWith(0, tracks);

      TrackPlayer.insertTrack("invalid" as never, track);
      expect(ExpoTrackPlayerModule.insertTrack).toHaveBeenCalledWith(0, track);
    } finally {
      Asset.fromModule = origFromModule;
    }
  });

  test("metadata, remote controls, browse tree, and sleep timer", () => {
    const metadata = { title: "New Title", artist: "New Artist", album: "Album" };
    TrackPlayer.updateMetadata(metadata);
    expect(ExpoTrackPlayerModule.updateMetadata).toHaveBeenCalledWith(metadata);

    const remoteConfig = { capabilities: [], forwardInterval: 15, backwardInterval: 10 };
    TrackPlayer.setRemoteControls(remoteConfig);
    expect(ExpoTrackPlayerModule.setRemoteControls).toHaveBeenCalledWith(remoteConfig);

    const browseTree = [{ id: "root", title: "Root Node", children: [] }];
    TrackPlayer.setBrowseTree(browseTree);
    expect(ExpoTrackPlayerModule.setBrowseTree).toHaveBeenCalledWith(browseTree);

    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(100_000);
    try {
      TrackPlayer.setSleepTimer({ duration: 60 });
      expect(ExpoTrackPlayerModule.setSleepTimer).toHaveBeenCalledWith(60);
      expect(store.getSleepTimerSnapshot()).toEqual({ mode: "duration", endTimestamp: 160_000 });
    } finally {
      nowSpy.mockRestore();
    }

    TrackPlayer.setSleepTimer({ afterTracks: 2.7 });
    expect(ExpoTrackPlayerModule.setSleepTimerTracks).toHaveBeenCalledWith(2);
    expect(store.getSleepTimerSnapshot()).toEqual({ mode: "tracks", remainingTracks: 2 });

    // Invalid / empty / both-provided inputs call clearSleepTimer()
    (ExpoTrackPlayerModule.clearSleepTimer as jest.Mock).mockClear();
    TrackPlayer.setSleepTimer({ duration: 0 });
    expect(store.getSleepTimerSnapshot()).toBeNull();
    TrackPlayer.setSleepTimer({ duration: -5 });
    TrackPlayer.setSleepTimer({ duration: Number.NaN });
    TrackPlayer.setSleepTimer({ duration: Infinity });
    TrackPlayer.setSleepTimer({ afterTracks: 0.5 });
    TrackPlayer.setSleepTimer({ afterTracks: -1.5 });
    TrackPlayer.setSleepTimer({ afterTracks: NaN });
    TrackPlayer.setSleepTimer({ afterTracks: "2" } as never);
    TrackPlayer.setSleepTimer({ duration: "10" } as never);
    TrackPlayer.setSleepTimer({} as never);
    TrackPlayer.setSleepTimer({ duration: 10, afterTracks: 2 } as never);
    expect(ExpoTrackPlayerModule.clearSleepTimer).toHaveBeenCalledTimes(11);

    (ExpoTrackPlayerModule.setSleepTimerTracks as jest.Mock).mockClear();
    TrackPlayer.setSleepTimer({ afterTracks: 1.0 });
    expect(ExpoTrackPlayerModule.setSleepTimerTracks).toHaveBeenCalledWith(1);
    expect(store.getSleepTimerSnapshot()).toEqual({ mode: "tracks", remainingTracks: 1 });

    (ExpoTrackPlayerModule.clearSleepTimer as jest.Mock).mockClear();
    TrackPlayer.clearSleepTimer();
    expect(ExpoTrackPlayerModule.clearSleepTimer).toHaveBeenCalledTimes(1);
    expect(store.getSleepTimerSnapshot()).toBeNull();
  });

  test("updateMetadata and setBrowseTree resolve local numeric assets before forwarding", () => {
    const { Image } = require("react-native");
    const { Asset } = require("expo-asset");
    const origResolveArtwork = Image.resolveAssetSource;
    const origFromModule = Asset.fromModule;
    Image.resolveAssetSource = jest.fn((id: number) => ({ uri: `asset-img-${id}` }));
    Asset.fromModule = jest.fn((id: number) => ({ localUri: `local-audio-${id}` }));

    try {
      TrackPlayer.updateMetadata({ title: "T", artwork: 12 });
      expect(ExpoTrackPlayerModule.updateMetadata).toHaveBeenCalledWith({
        title: "T",
        artwork: "asset-img-12",
      });

      TrackPlayer.setBrowseTree([
        {
          id: "folder",
          title: "Folder",
          artwork: 21,
          children: [
            {
              id: "item",
              title: "Song",
              artwork: 22,
              track: { id: "s1", uri: 33, artwork: 44 },
            },
          ],
        },
      ]);
      expect(ExpoTrackPlayerModule.setBrowseTree).toHaveBeenCalledWith([
        {
          id: "folder",
          title: "Folder",
          artwork: "asset-img-21",
          children: [
            {
              id: "item",
              title: "Song",
              artwork: "asset-img-22",
              track: { id: "s1", uri: "local-audio-33", artwork: "asset-img-44" },
            },
          ],
        },
      ]);
    } finally {
      Image.resolveAssetSource = origResolveArtwork;
      Asset.fromModule = origFromModule;
    }
  });

  test("additional invalid-input warnings, fallbacks, and listener edge cases", async () => {
    const track = { id: "1", uri: "https://example.com/a.mp3" };
    TrackPlayer.skipTo(-1);
    TrackPlayer.addTracks(null as never);
    TrackPlayer.insertTracks(0, null as never);
    TrackPlayer.removeTrack(-1);
    TrackPlayer.removeTracks(-1, 2);
    TrackPlayer.replaceTrack(-1, track);
    TrackPlayer.replaceTracks(0, 1, null as never);
    TrackPlayer.moveTrack(-1, 1);
    TrackPlayer.setBrowseTree(null as never);
    TrackPlayer.setRemoteControls(null as never);
    TrackPlayer.updateMetadata(null as never);
    (ExpoTrackPlayerModule.clearSleepTimer as jest.Mock).mockClear();
    TrackPlayer.setSleepTimer(null as never);

    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid index for skipTo:",
      -1,
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] addTracks expected an array of tracks",
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] insertTracks expected an array of tracks",
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid track index for removeTrack:",
      -1,
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid range parameters for removeTracks:",
      -1,
      2,
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid track index for replaceTrack:",
      -1,
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] replaceTracks expected an array of tracks",
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid indices for moveTrack:",
      -1,
      1,
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] setBrowseTree expected an array of nodes",
    );
    expect(ExpoTrackPlayerModule.clearSleepTimer).toHaveBeenCalledTimes(1);

    // Unsupported event name warns and returns safe remover
    const unsupportedSub = TrackPlayer.addEventListener("not-an-event" as Event, () => {});
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Event not-an-event is not supported by addEventListener.",
    );
    expect(() => unsupportedSub.remove()).not.toThrow();

    // Listener error isolation + PlaybackError on Error state + Autoplay with currentIndex -1
    const handlers = new Map<string, (raw: unknown) => void>();
    (ExpoTrackPlayerModule.addListener as jest.Mock).mockImplementation(
      (event: string, cb: (raw: unknown) => void) => {
        handlers.set(event, cb);
        return { remove: jest.fn() };
      },
    );
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const onError = jest.fn();
    const onAutoplay = jest.fn();
    const badListener = jest.fn(() => {
      throw new Error("boom");
    });
    const subBad = TrackPlayer.addEventListener(Event.PlaybackError, badListener);
    const subGood = TrackPlayer.addEventListener(Event.PlaybackError, onError);
    const subAuto = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, onAutoplay);

    await TrackPlayer.setup({});
    handlers.get(INTERNAL_STATE_CHANGED)?.({
      state: PlaybackState.Error,
      error: "decoder failed",
    });
    expect(badListener).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: "unknown", message: "decoder failed" }),
    );

    handlers.get(INTERNAL_AUTOPLAY_TRACK_REQUESTED)?.({
      requestId: "r-empty",
      currentIndex: -1,
    });
    expect(onAutoplay).toHaveBeenCalledWith(
      expect.objectContaining({ lastTrack: null, queue: [] }),
    );

    subBad.remove();
    subGood.remove();
    subAuto.remove();

    // Unsubscribed listener stops receiving further callbacks
    const onErrorAfterRemove = onError.mock.calls.length;
    handlers.get(INTERNAL_STATE_CHANGED)?.({
      state: PlaybackState.Error,
      error: "after unsubscribe",
    });
    expect(onError).toHaveBeenCalledTimes(onErrorAfterRemove);
    consoleErrorSpy.mockRestore();
  });

  test("TrackSourceRequested toggles native listener flag cleanly and resolve is single-use", async () => {
    expect("resolveTrackSource" in TrackPlayer).toBe(false);
    expect("setTrackSourceListenerEnabled" in TrackPlayer).toBe(false);

    const handlers = new Map<string, (raw: unknown) => void>();
    (ExpoTrackPlayerModule.addListener as jest.Mock).mockImplementation(
      (event: string, cb: (raw: unknown) => void) => {
        handlers.set(event, cb);
        return { remove: jest.fn() };
      },
    );

    const received: { index: number; reason: string; resolve: (p: unknown) => void }[] = [];
    const sub1 = TrackPlayer.addEventListener(Event.TrackSourceRequested, (evt) =>
      received.push(evt as never),
    );
    expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenLastCalledWith(true);

    const sub2 = TrackPlayer.addEventListener(Event.TrackSourceRequested, () => {});
    expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenCalledTimes(1);

    // Re-syncs flag after setup resolves
    await TrackPlayer.setup({});
    expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenLastCalledWith(true);

    store.updateQueue([{ id: "s1", uri: "" }], [0], 0);
    handlers.get(INTERNAL_TRACK_SOURCE_REQUESTED)?.({
      requestId: "req-1",
      index: 0,
      reason: "missing",
    });
    expect(received).toHaveLength(1);
    received[0].resolve({ uri: "https://example.com/fresh.mp3", expiresAt: 123456 });
    received[0].resolve({ uri: "https://example.com/ignored.mp3" });
    expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenCalledTimes(1);
    expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenCalledWith("req-1", {
      uri: "https://example.com/fresh.mp3",
      expiresAt: 123456,
    });

    // Missing track index resolves immediately with null
    handlers.get(INTERNAL_TRACK_SOURCE_REQUESTED)?.({
      requestId: "req-missing",
      index: 99,
      reason: "missing",
    });
    expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenLastCalledWith("req-missing", null);

    // Double-removing sub1 must not prematurely disable listener while sub2 is active
    sub1.remove();
    sub1.remove();
    expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenLastCalledWith(true);

    sub2.remove();
    expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenLastCalledWith(false);

    // Extra remove after last listener is already gone does not toggle native again
    const callCount = (ExpoTrackPlayerModule.setTrackSourceListenerEnabled as jest.Mock).mock.calls
      .length;
    sub2.remove();
    expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenCalledTimes(callCount);
  });

  test("TrackSourceRequested forwards error payload, resolve(null), and headers/mimeType patches", async () => {
    const handlers = new Map<string, (raw: unknown) => void>();
    (ExpoTrackPlayerModule.addListener as jest.Mock).mockImplementation(
      (event: string, cb: (raw: unknown) => void) => {
        handlers.set(event, cb);
        return { remove: jest.fn() };
      },
    );

    const events: {
      index: number;
      reason: string;
      error?: { code: string; message: string; trackIndex?: number; track?: { id: string } };
      resolve: (p: unknown) => void;
    }[] = [];
    const sub = TrackPlayer.addEventListener(Event.TrackSourceRequested, (evt) =>
      events.push(evt as never),
    );
    await TrackPlayer.setup({});

    store.updateQueue([{ id: "s-err", uri: "https://example.com/403.mp3" }], [0], 0);
    handlers.get(INTERNAL_TRACK_SOURCE_REQUESTED)?.({
      requestId: "req-err",
      index: 0,
      reason: "error",
      error: { code: "network", message: "HTTP 403" },
    });

    expect(events).toHaveLength(1);
    expect(events[0].error).toEqual({
      code: "network",
      message: "HTTP 403",
      trackIndex: 0,
      track: { id: "s-err", uri: "https://example.com/403.mp3" },
    });
    events[0].resolve({
      uri: "https://example.com/signed.mp3",
      headers: { Authorization: "Bearer abc" },
      mimeType: "audio/mpeg",
    });
    expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenLastCalledWith("req-err", {
      uri: "https://example.com/signed.mp3",
      headers: { Authorization: "Bearer abc" },
      mimeType: "audio/mpeg",
    });

    // resolve(null) forwards null cleanly
    handlers.get(INTERNAL_TRACK_SOURCE_REQUESTED)?.({
      requestId: "req-null",
      index: 0,
      reason: "expired",
    });
    expect(events).toHaveLength(2);
    events[1].resolve(null);
    expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenLastCalledWith("req-null", null);

    // Numeric require(...) uri resolves via Asset.fromModule and forwards null when unresolved
    const { Asset } = require("expo-asset");
    const origFromModule = Asset.fromModule;
    try {
      Asset.fromModule = jest.fn((id: number) => ({ localUri: `local-audio-${id}` }));
      handlers.get(INTERNAL_TRACK_SOURCE_REQUESTED)?.({
        requestId: "req-asset-ok",
        index: 0,
        reason: "missing",
      });
      events[2].resolve({ uri: 42 });
      expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenLastCalledWith("req-asset-ok", {
        uri: "local-audio-42",
      });

      Asset.fromModule = jest.fn(() => ({ localUri: null, uri: "" }));
      handlers.get(INTERNAL_TRACK_SOURCE_REQUESTED)?.({
        requestId: "req-asset-fail",
        index: 0,
        reason: "missing",
      });
      events[3].resolve({ uri: 99 });
      expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenLastCalledWith(
        "req-asset-fail",
        null,
      );
    } finally {
      Asset.fromModule = origFromModule;
    }

    sub.remove();
  });

  test("setQueue forwards sanitized SetQueueOptions and warns on non-finite startIndex", () => {
    const tracks = [
      { id: "1", uri: "https://example.com/a.mp3" },
      { id: "2", uri: "https://example.com/b.mp3" },
    ];

    (ExpoTrackPlayerModule.setQueue as jest.Mock).mockClear();
    TrackPlayer.setQueue(tracks);
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenLastCalledWith(tracks);

    TrackPlayer.setQueue(tracks, { startIndex: 1, startPlaying: true });
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenLastCalledWith(tracks, {
      startIndex: 1,
      startPlaying: true,
    });

    TrackPlayer.setQueue(tracks, { startIndex: -3 });
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenLastCalledWith(tracks, {
      startIndex: 0,
      startPlaying: false,
    });

    TrackPlayer.setQueue(tracks, { startIndex: 1.9, startPlaying: true });
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenLastCalledWith(tracks, {
      startIndex: 1,
      startPlaying: true,
    });

    TrackPlayer.setQueue(tracks, { startIndex: Number.NaN, startPlaying: false });
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Invalid startIndex for setQueue:",
      Number.NaN,
    );
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenLastCalledWith(tracks, {
      startPlaying: false,
    });
  });

  test("getSnapshot returns a clean, detached PlaybackSnapshot including volume and without ICY overlay", () => {
    const empty = TrackPlayer.getSnapshot();
    expect(empty).toMatchObject({
      version: 1,
      queue: [],
      playbackOrder: [],
      currentIndex: -1,
      currentTime: 0,
      repeatMode: RepeatMode.None,
      shuffleMode: false,
      playbackSpeed: 1,
      volume: 1,
    });
    expect(typeof empty.savedAt).toBe("number");

    const tracks = [
      { id: "1", uri: "https://example.com/1.mp3", title: "Original 1" },
      { id: "2", uri: "https://example.com/2.mp3", title: "Original 2" },
    ];
    store.updateQueue(tracks, [1, 0], 1);
    store.updateActiveMetadata({ title: "ICY Title" });
    store.updateProgress(42.5, 60, 180);
    store.updateRepeatMode(RepeatMode.Autoplay);
    store.updateShuffleMode(true);
    store.updatePlaybackSpeed(1.25);
    store.updateVolume(0.6);

    const snap = TrackPlayer.getSnapshot();
    expect(snap).toMatchObject({
      version: 1,
      queue: tracks,
      playbackOrder: [1, 0],
      currentIndex: 1,
      currentTime: 42.5,
      repeatMode: RepeatMode.Autoplay,
      shuffleMode: true,
      playbackSpeed: 1.25,
      volume: 0.6,
    });
    // ICY overlay must not leak into snapshot queue
    expect(snap.queue[1].title).toBe("Original 2");

    // Mutating returned snapshot must not affect internal store
    snap.queue[0].title = "Mutated";
    snap.playbackOrder.push(99);
    expect(store.getQueueSnapshot()[0].title).toBe("Original 1");
    expect(store.getPlaybackOrderSnapshot()).toEqual([1, 0]);

    // When shuffle is off or stored order length mismatches, normalize to sequential [0..n-1]
    store.updateShuffleMode(true);
    store.updatePlaybackOrder([0]);
    expect(TrackPlayer.getSnapshot().playbackOrder).toEqual([0, 1]);
    store.updateShuffleMode(false);
    expect(TrackPlayer.getSnapshot().playbackOrder).toEqual([0, 1]);

    // Out-of-bounds currentIndex normalizes to -1
    store.updateNowPlaying(99);
    expect(TrackPlayer.getSnapshot().currentIndex).toBe(-1);
  });

  test("restoreSnapshot restores full valid snapshot paused and bypasses stale store queue length", () => {
    const tracks = [
      { id: "1", uri: "https://example.com/1.mp3", title: "One" },
      { id: "2", uri: "https://example.com/2.mp3", title: "Two" },
      { id: "3", uri: "https://example.com/3.mp3", title: "Three" },
    ];
    TrackPlayer.restoreSnapshot({
      version: 1,
      queue: tracks,
      playbackOrder: [2, 0, 1],
      currentIndex: 2,
      currentTime: 35.5,
      repeatMode: RepeatMode.Autoplay,
      shuffleMode: true,
      playbackSpeed: 1.5,
      volume: 0.4,
      savedAt: Date.now(),
    });

    expect(ExpoTrackPlayerModule.setVolume).toHaveBeenCalledWith(0.4);
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).toHaveBeenCalledWith(1.5);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.Autoplay);
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenCalledWith(tracks, {
      startIndex: 2,
      startPlaying: false,
    });
    expect(ExpoTrackPlayerModule.reshuffle).toHaveBeenCalledWith([2, 0, 1]);
    expect(ExpoTrackPlayerModule.setShuffleMode).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.seekTo).toHaveBeenCalledWith(35.5);
    expect(ExpoTrackPlayerModule.play).not.toHaveBeenCalled();
  });

  test("restoreSnapshot handles non-objects, unsupported version, partial, broken, and empty snapshots safely", () => {
    // Non-objects & unsupported version are safe no-ops
    TrackPlayer.restoreSnapshot(null);
    TrackPlayer.restoreSnapshot(undefined);
    TrackPlayer.restoreSnapshot("bad" as never);
    TrackPlayer.restoreSnapshot([] as never);
    TrackPlayer.restoreSnapshot(42 as never);
    expect(ExpoTrackPlayerModule.setQueue).not.toHaveBeenCalled();

    TrackPlayer.restoreSnapshot({
      version: 2 as never,
      volume: 0.2,
      playbackSpeed: 1.5,
      repeatMode: RepeatMode.Queue,
      shuffleMode: true,
      currentTime: 10,
    });
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "[expo-track-player] Unsupported snapshot version:",
      2,
    );
    expect(ExpoTrackPlayerModule.setVolume).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setRepeatMode).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setShuffleMode).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.seekTo).not.toHaveBeenCalled();

    // Partial settings-only snapshot touches only provided valid fields
    TrackPlayer.restoreSnapshot({
      volume: 2.0,
      playbackSpeed: Number.NaN,
      repeatMode: "invalid" as never,
    });
    expect(ExpoTrackPlayerModule.setVolume).toHaveBeenCalledWith(1.0);
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setRepeatMode).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setQueue).not.toHaveBeenCalled();

    // Broken queue drops invalid items and omits startIndex/playbackOrder to avoid misalignment
    jest.clearAllMocks();
    TrackPlayer.restoreSnapshot({
      queue: [
        null as never,
        { id: "ok1", uri: "" }, // lazy URI stays valid
        { id: "bad", uri: null as never },
        { id: "ok2", uri: "https://example.com/2.mp3" },
      ],
      currentIndex: 3,
      shuffleMode: true,
      playbackOrder: [3, 1, 2, 0],
      currentTime: 10,
    });
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenCalledWith(
      [
        { id: "ok1", uri: "" },
        { id: "ok2", uri: "https://example.com/2.mp3" },
      ],
      { startPlaying: false },
    );
    expect(ExpoTrackPlayerModule.reshuffle).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(true);
    expect(ExpoTrackPlayerModule.seekTo).toHaveBeenCalledWith(10);

    // Mismatched playbackOrder length while queue is intact falls back to setShuffleMode(true)
    jest.clearAllMocks();
    TrackPlayer.restoreSnapshot({
      queue: [
        { id: "a", uri: "a.mp3" },
        { id: "b", uri: "b.mp3" },
      ],
      shuffleMode: true,
      playbackOrder: [0],
    });
    expect(ExpoTrackPlayerModule.reshuffle).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(true);

    // Invalid permutation while queue is intact falls back to setShuffleMode(true)
    jest.clearAllMocks();
    TrackPlayer.restoreSnapshot({
      queue: [
        { id: "a", uri: "a.mp3" },
        { id: "b", uri: "b.mp3" },
      ],
      shuffleMode: true,
      playbackOrder: [0, 0],
      currentIndex: -1,
      currentTime: 15,
    });
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenCalledWith(
      [
        { id: "a", uri: "a.mp3" },
        { id: "b", uri: "b.mp3" },
      ],
      { startPlaying: false },
    );
    expect(ExpoTrackPlayerModule.reshuffle).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(true);
    // currentIndex === -1 skips seekTo
    expect(ExpoTrackPlayerModule.seekTo).not.toHaveBeenCalled();

    // Empty queue clears queue, applies shuffleMode, and skips seekTo
    jest.clearAllMocks();
    TrackPlayer.restoreSnapshot({ queue: [], shuffleMode: false, currentTime: 25 });
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenCalledWith([]);
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(false);
    expect(ExpoTrackPlayerModule.seekTo).not.toHaveBeenCalled();

    // Non-empty queue with shuffleMode: false explicitly turns shuffle off
    jest.clearAllMocks();
    TrackPlayer.restoreSnapshot({
      queue: [{ id: "s", uri: "s.mp3" }],
      shuffleMode: false,
    });
    expect(ExpoTrackPlayerModule.setQueue).toHaveBeenCalledWith([{ id: "s", uri: "s.mp3" }], {
      startPlaying: false,
    });
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(false);

    // Partial snapshot without queue: shuffleMode: false must NOT call reshuffle
    jest.clearAllMocks();
    store.updateQueue(
      [
        { id: "x", uri: "x.mp3" },
        { id: "y", uri: "y.mp3" },
      ],
      [0, 1],
      0,
    );
    TrackPlayer.restoreSnapshot({
      shuffleMode: false,
      playbackOrder: [1, 0],
      currentIndex: 1,
      currentTime: 12,
    });
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(false);
    expect(ExpoTrackPlayerModule.reshuffle).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.skipTo).toHaveBeenCalledWith(1);
    expect(ExpoTrackPlayerModule.seekTo).toHaveBeenCalledWith(12);

    // Partial snapshot without queue: shuffleMode: true DOES call reshuffle
    jest.clearAllMocks();
    TrackPlayer.restoreSnapshot({
      shuffleMode: true,
      playbackOrder: [1, 0],
      currentIndex: 1,
    });
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(true);
    expect(ExpoTrackPlayerModule.reshuffle).toHaveBeenCalledWith([1, 0]);
    expect(ExpoTrackPlayerModule.skipTo).toHaveBeenCalledWith(1);

    // Partial snapshot without queue: omitted shuffleMode while store is shuffled DOES call reshuffle
    jest.clearAllMocks();
    store.updateShuffleMode(true);
    TrackPlayer.restoreSnapshot({
      playbackOrder: [1, 0],
    });
    expect(ExpoTrackPlayerModule.setShuffleMode).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.reshuffle).toHaveBeenCalledWith([1, 0]);
  });

  test("regression fixes: stop transitions, QueueChanged->TrackChanged previousTrack, deferred TrackSource unsubscribe, and batch validation", async () => {
    const handlers = new Map<string, (raw: unknown) => void>();
    (ExpoTrackPlayerModule.addListener as jest.Mock).mockImplementation(
      (event: string, cb: (raw: unknown) => void) => {
        handlers.set(event, cb);
        return { remove: jest.fn() };
      },
    );

    const stateChanges: PlaybackState[] = [];
    const playingChanges: boolean[] = [];
    const trackChanges: {
      previousIndex: number;
      previousId: string | null;
      currentId: string | null;
    }[] = [];

    const s1 = TrackPlayer.addEventListener(Event.PlaybackStateChanged, (e) =>
      stateChanges.push(e.currentState),
    );
    const s2 = TrackPlayer.addEventListener(Event.IsPlayingChanged, (e) =>
      playingChanges.push(e.isPlaying),
    );
    const s3 = TrackPlayer.addEventListener(Event.TrackChanged, (e) =>
      trackChanges.push({
        previousIndex: e.previousIndex,
        previousId: e.previousTrack?.id ?? null,
        currentId: e.currentTrack?.id ?? null,
      }),
    );

    await TrackPlayer.setup();
    const trackA = { id: "a", uri: "https://example.com/a.mp3" };
    const trackB = { id: "b", uri: "https://example.com/b.mp3" };
    store.updatePlaybackState(PlaybackState.Ready);
    store.updateIsPlaying(true);

    // stop() delegates directly without optimistically clearing the store
    TrackPlayer.stop();
    expect(ExpoTrackPlayerModule.stop).toHaveBeenCalled();
    expect(stateChanges).toEqual([]);
    expect(playingChanges).toEqual([]);

    // INTERNAL_QUEUE_CHANGED followed by INTERNAL_TRACK_CHANGED preserves previousIndex & previousTrack
    handlers.get(INTERNAL_QUEUE_CHANGED)?.({
      tracks: [trackA, trackB],
      playbackOrder: [0, 1],
      currentIndex: 0,
      reason: "add",
    });
    handlers.get(INTERNAL_TRACK_CHANGED)?.({ track: 0, reason: "skipped-to" });

    handlers.get(INTERNAL_QUEUE_CHANGED)?.({
      tracks: [trackB],
      playbackOrder: [0],
      currentIndex: 0,
      reason: "remove",
    });
    handlers.get(INTERNAL_TRACK_CHANGED)?.({ track: 0, reason: "removed" });
    expect(trackChanges[trackChanges.length - 1]).toEqual({
      previousIndex: 0,
      previousId: "a",
      currentId: "b",
    });

    // Self-unsubscribing inside TrackSourceRequested defers setTrackSourceListenerEnabled(false) until resolve runs
    (ExpoTrackPlayerModule.setTrackSourceListenerEnabled as jest.Mock).mockClear();
    const sourceSub = TrackPlayer.addEventListener(Event.TrackSourceRequested, (e) => {
      sourceSub.remove();
      expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenCalledTimes(1);
      e.resolve({ uri: "https://example.com/fresh.mp3" });
    });
    handlers.get(INTERNAL_TRACK_SOURCE_REQUESTED)?.({
      requestId: "req-self",
      index: 0,
      reason: "missing",
    });
    expect(ExpoTrackPlayerModule.resolveTrackSource).toHaveBeenCalledWith("req-self", {
      uri: "https://example.com/fresh.mp3",
    });
    expect(ExpoTrackPlayerModule.setTrackSourceListenerEnabled).toHaveBeenLastCalledWith(false);

    // reshuffle on an empty store queue is a no-op (matches JSDoc & native/web)
    store.reset();
    (ExpoTrackPlayerModule.reshuffle as jest.Mock).mockClear();
    TrackPlayer.reshuffle([1, 0]);
    expect(ExpoTrackPlayerModule.reshuffle).not.toHaveBeenCalled();

    // Batch non-plain-object items warn & drop cleanly; fractional insert index floors; deep snapshot clone
    jest.clearAllMocks();
    TrackPlayer.addTracks([
      null as never,
      [] as never,
      { id: "ok", uri: "ok.mp3", extras: { nested: { x: 1 } } },
    ]);
    expect(consoleWarnSpy).toHaveBeenCalledTimes(2);
    expect(ExpoTrackPlayerModule.addTracks).toHaveBeenCalledWith([
      { id: "ok", uri: "ok.mp3", extras: { nested: { x: 1 } } },
    ]);
    TrackPlayer.insertTrack(1.9, trackA);
    expect(ExpoTrackPlayerModule.insertTrack).toHaveBeenCalledWith(1, trackA);

    store.updateQueue([{ id: "ok", uri: "ok.mp3", extras: { nested: { x: 1 } } }], [0], 0);
    const snap = TrackPlayer.getSnapshot();
    (snap.queue[0].extras as { nested: { x: number } }).nested.x = 999;
    expect(store.getQueueSnapshot()[0].extras).toEqual({ nested: { x: 1 } });

    s1.remove();
    s2.remove();
    s3.remove();
  });

  test("destructured TrackPlayer.setSleepTimer and TrackPlayer.restoreSnapshot work without this binding", () => {
    const { setSleepTimer, restoreSnapshot } = TrackPlayer;
    jest.clearAllMocks();

    setSleepTimer({ duration: 30 });
    expect(ExpoTrackPlayerModule.setSleepTimer).toHaveBeenCalledWith(30);
    setSleepTimer({ afterTracks: 2 });
    expect(ExpoTrackPlayerModule.setSleepTimerTracks).toHaveBeenCalledWith(2);
    setSleepTimer({} as never);
    expect(ExpoTrackPlayerModule.clearSleepTimer).toHaveBeenCalled();

    restoreSnapshot({ volume: 0.4, playbackSpeed: 1.5, repeatMode: RepeatMode.Queue });
    expect(ExpoTrackPlayerModule.setVolume).toHaveBeenCalledWith(0.4);
    expect(ExpoTrackPlayerModule.setPlaybackSpeed).toHaveBeenCalledWith(1.5);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.Queue);

    // Invalid-only queue snapshot must not wipe existing queue, but still applies flags
    jest.clearAllMocks();
    restoreSnapshot({
      queue: [{ bad: true } as never],
      shuffleMode: true,
      repeatMode: RepeatMode.Track,
    });
    expect(ExpoTrackPlayerModule.setQueue).not.toHaveBeenCalled();
    expect(ExpoTrackPlayerModule.setShuffleMode).toHaveBeenCalledWith(true);
    expect(ExpoTrackPlayerModule.setRepeatMode).toHaveBeenCalledWith(RepeatMode.Track);
  });

  test("covers all-invalid track arrays, non-cloneable extras, and omitted playbackOrder in QueueChanged", async () => {
    const { Asset } = require("expo-asset");
    const origFromModule = Asset.fromModule;
    try {
      Asset.fromModule = jest.fn(() => ({ localUri: undefined, uri: undefined }));
      // All-invalid array returns null / no-op
      jest.clearAllMocks();
      TrackPlayer.addTracks([null as never, { id: "bad", uri: 123 } as never]);
      expect(ExpoTrackPlayerModule.addTracks).not.toHaveBeenCalled();
    } finally {
      Asset.fromModule = origFromModule;
    }

    // Non-cloneable extras fall back to shallow clone in getSnapshot
    const cb = () => {};
    store.updateQueue([{ id: "fn", uri: "fn.mp3", extras: { cb } }], [0], 0);
    const snap = TrackPlayer.getSnapshot();
    expect(snap.queue[0].id).toBe("fn");
    expect(snap.queue[0].extras).not.toBe(store.getQueueSnapshot()[0].extras);
    expect(snap.queue[0].extras?.cb).toBe(cb);

    // INTERNAL_QUEUE_CHANGED with omitted playbackOrder populates sequential order when unshuffled
    const handlers = new Map<string, (raw: unknown) => void>();
    (ExpoTrackPlayerModule.addListener as jest.Mock).mockImplementation(
      (event: string, cb: (raw: unknown) => void) => {
        handlers.set(event, cb);
        return { remove: jest.fn() };
      },
    );
    const queueEvents: { playbackOrder: number[] }[] = [];
    const sub = TrackPlayer.addEventListener(Event.QueueChanged, (e) => queueEvents.push(e));
    await TrackPlayer.setup();

    store.updateShuffleMode(false);
    handlers.get(INTERNAL_QUEUE_CHANGED)?.({
      tracks: [
        { id: "1", uri: "1.mp3" },
        { id: "2", uri: "2.mp3" },
      ],
    });
    expect(queueEvents[queueEvents.length - 1].playbackOrder).toEqual([0, 1]);

    store.updateShuffleMode(true);
    handlers.get(INTERNAL_QUEUE_CHANGED)?.({
      tracks: [
        { id: "1", uri: "1.mp3" },
        { id: "2", uri: "2.mp3" },
      ],
    });
    expect(queueEvents[queueEvents.length - 1].playbackOrder).toEqual([]);
    sub.remove();
  });
});
