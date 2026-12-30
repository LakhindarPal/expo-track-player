import { _resetSetupStateForTesting, TrackPlayer } from "../ExpoTrackPlayer";
import { store } from "../state/store";
import { Event, PlaybackState, RepeatMode, type Track } from "../types";

let mockNativeQueue: Track[] = [];
let mockNativeOrder: number[] = [];
let mockNativeIndex = -1;
let mockNativeRepeatMode: RepeatMode = RepeatMode.None;
let mockAutoplayReqId: string | null = null;
let mockPendingAutoplay: Track | null = null;
let mockWaitingForNext = false;

jest.mock("../ExpoTrackPlayerModule", () => {
  const { PlaybackState, RepeatMode } = require("../types");
  const {
    INTERNAL_AUTOPLAY_TRACK_REQUESTED,
    INTERNAL_IS_PLAYING_CHANGED,
    INTERNAL_PLAYBACK_ENDED,
    INTERNAL_QUEUE_CHANGED,
    INTERNAL_REPEAT_MODE_CHANGED,
    INTERNAL_SHUFFLE_MODE_CHANGED,
    INTERNAL_STATE_CHANGED,
    INTERNAL_TRACK_CHANGED,
  } = require("../types/events");

  const listeners: Record<string, Function> = {};

  const maybeRequestAutoplay = () => {
    if (
      mockNativeRepeatMode === RepeatMode.Autoplay &&
      mockNativeOrder.length > 0 &&
      mockNativeOrder.indexOf(mockNativeIndex) === mockNativeOrder.length - 1
    ) {
      mockAutoplayReqId = `req-${Date.now()}-${Math.random()}`;
      listeners[INTERNAL_AUTOPLAY_TRACK_REQUESTED]?.({
        requestId: mockAutoplayReqId,
        currentIndex: mockNativeIndex,
      });
    }
  };

  const promoteAutoplay = () => {
    if (!mockPendingAutoplay) {
      return;
    }
    const track = mockPendingAutoplay;
    mockPendingAutoplay = null;
    mockAutoplayReqId = null;
    mockWaitingForNext = false;
    const newIndex = mockNativeQueue.length;
    mockNativeQueue.push(track);
    mockNativeOrder.push(newIndex);
    mockNativeIndex = newIndex;
    listeners[INTERNAL_QUEUE_CHANGED]?.({
      tracks: [...mockNativeQueue],
      playbackOrder: [...mockNativeOrder],
      currentIndex: mockNativeIndex,
      reason: "autoplay",
    });
    listeners[INTERNAL_TRACK_CHANGED]?.({ track: newIndex, reason: "autoplay" });
    maybeRequestAutoplay();
  };

  return {
    setup: jest.fn().mockResolvedValue(undefined),
    addListener: jest.fn((eventName: string, handler: Function) => {
      listeners[eventName] = handler;
      return { remove: jest.fn() };
    }),
    play: jest.fn(() => {
      listeners[INTERNAL_STATE_CHANGED]?.({ state: PlaybackState.Ready });
      listeners[INTERNAL_IS_PLAYING_CHANGED]?.({ isPlaying: true });
      maybeRequestAutoplay();
    }),
    pause: jest.fn(() => {
      listeners[INTERNAL_IS_PLAYING_CHANGED]?.({ isPlaying: false });
      listeners[INTERNAL_STATE_CHANGED]?.({ state: PlaybackState.Ready });
    }),
    stop: jest.fn(() => {
      mockNativeQueue = [];
      mockNativeOrder = [];
      mockNativeIndex = -1;
      mockAutoplayReqId = null;
      mockPendingAutoplay = null;
      mockWaitingForNext = false;
      listeners[INTERNAL_IS_PLAYING_CHANGED]?.({ isPlaying: false });
      listeners[INTERNAL_STATE_CHANGED]?.({ state: PlaybackState.Idle });
    }),
    setQueue: jest.fn(
      (tracks: Track[], options?: { startIndex?: number; startPlaying?: boolean }) => {
        mockAutoplayReqId = null;
        mockPendingAutoplay = null;
        mockNativeQueue = [...tracks];
        mockNativeOrder = tracks.map((_, i) => i);
        if (tracks.length === 0) {
          mockNativeIndex = -1;
        } else if (typeof options?.startIndex === "number" && Number.isFinite(options.startIndex)) {
          mockNativeIndex = Math.max(
            0,
            Math.min(Math.floor(options.startIndex), tracks.length - 1),
          );
        } else {
          mockNativeIndex = 0;
        }
        listeners[INTERNAL_QUEUE_CHANGED]?.({
          tracks: [...mockNativeQueue],
          playbackOrder: [...mockNativeOrder],
          currentIndex: mockNativeIndex,
          reason: tracks.length === 0 ? "clear" : "replace",
        });
        if (options?.startPlaying && mockNativeIndex >= 0) {
          listeners[INTERNAL_STATE_CHANGED]?.({ state: PlaybackState.Ready });
          listeners[INTERNAL_IS_PLAYING_CHANGED]?.({ isPlaying: true });
        }
      },
    ),
    addTrack: jest.fn((track: Track) => {
      mockAutoplayReqId = null;
      mockPendingAutoplay = null;
      mockNativeQueue.push(track);
      mockNativeOrder.push(mockNativeQueue.length - 1);
      listeners[INTERNAL_QUEUE_CHANGED]?.({
        tracks: [...mockNativeQueue],
        playbackOrder: [...mockNativeOrder],
        currentIndex: mockNativeIndex,
        reason: "add",
      });
    }),
    clearQueue: jest.fn(() => {
      mockAutoplayReqId = null;
      mockPendingAutoplay = null;
      mockNativeQueue = [];
      mockNativeOrder = [];
      mockNativeIndex = -1;
      listeners[INTERNAL_QUEUE_CHANGED]?.({
        tracks: [],
        playbackOrder: [],
        currentIndex: -1,
        reason: "clear",
      });
    }),
    skipTo: jest.fn((index: number) => {
      mockAutoplayReqId = null;
      mockPendingAutoplay = null;
      mockNativeIndex = index;
      listeners[INTERNAL_TRACK_CHANGED]?.({ track: index, reason: "skipped-to" });
      maybeRequestAutoplay();
    }),
    next: jest.fn(() => {
      if (mockNativeQueue.length === 0) {
        return;
      }
      const orderIdx = mockNativeOrder.indexOf(mockNativeIndex);
      if (mockNativeRepeatMode === RepeatMode.Autoplay && orderIdx === mockNativeOrder.length - 1) {
        if (mockPendingAutoplay) {
          promoteAutoplay();
        } else if (mockAutoplayReqId) {
          mockWaitingForNext = true;
          listeners[INTERNAL_STATE_CHANGED]?.({ state: PlaybackState.Buffering });
        }
        return;
      }
      if (orderIdx + 1 < mockNativeOrder.length) {
        mockNativeIndex = mockNativeOrder[orderIdx + 1];
        listeners[INTERNAL_TRACK_CHANGED]?.({ track: mockNativeIndex, reason: "skipped-next" });
        maybeRequestAutoplay();
      } else if (mockNativeRepeatMode === RepeatMode.Queue) {
        mockNativeIndex = mockNativeOrder[0];
        listeners[INTERNAL_TRACK_CHANGED]?.({ track: mockNativeIndex, reason: "skipped-next" });
      } else {
        listeners[INTERNAL_PLAYBACK_ENDED]?.({ track: mockNativeIndex });
      }
    }),
    previous: jest.fn(() => {
      const orderIdx = mockNativeOrder.indexOf(mockNativeIndex);
      if (orderIdx > 0) {
        mockNativeIndex = mockNativeOrder[orderIdx - 1];
        listeners[INTERNAL_TRACK_CHANGED]?.({ track: mockNativeIndex, reason: "skipped-previous" });
      }
    }),
    setRepeatMode: jest.fn((mode: RepeatMode) => {
      mockNativeRepeatMode = mode;
      if (mode !== RepeatMode.Autoplay) {
        mockAutoplayReqId = null;
        mockPendingAutoplay = null;
        mockWaitingForNext = false;
      }
      listeners[INTERNAL_REPEAT_MODE_CHANGED]?.({ repeatMode: mode });
      maybeRequestAutoplay();
    }),
    setShuffleMode: jest.fn((mode: boolean) => {
      mockAutoplayReqId = null;
      mockPendingAutoplay = null;
      if (mode) {
        if (mockNativeQueue.length === 0) {
          mockNativeOrder = [];
        } else {
          const current =
            mockNativeIndex >= 0 && mockNativeIndex < mockNativeQueue.length ? mockNativeIndex : 0;
          const rest = mockNativeQueue
            .map((_, i) => i)
            .filter((i) => i !== current)
            .reverse();
          mockNativeOrder = [current, ...rest];
        }
      } else {
        mockNativeOrder = mockNativeQueue.map((_, i) => i);
      }
      listeners[INTERNAL_SHUFFLE_MODE_CHANGED]?.({
        isShuffleEnabled: mode,
        playbackOrder: [...mockNativeOrder],
      });
    }),
    reshuffle: jest.fn((order?: number[]) => {
      mockNativeOrder = order ? [...order] : [...mockNativeOrder].reverse();
      listeners[INTERNAL_SHUFFLE_MODE_CHANGED]?.({
        isShuffleEnabled: true,
        playbackOrder: [...mockNativeOrder],
      });
    }),
    setAutoplayTrack: jest.fn((requestId: string, track: Track | null) => {
      if (requestId !== mockAutoplayReqId) {
        return;
      }
      if (!track) {
        mockAutoplayReqId = null;
        mockPendingAutoplay = null;
        if (mockWaitingForNext) {
          mockWaitingForNext = false;
          listeners[INTERNAL_PLAYBACK_ENDED]?.({ track: mockNativeIndex });
        }
        return;
      }
      mockPendingAutoplay = track;
      if (mockWaitingForNext) {
        promoteAutoplay();
      }
    }),
  };
});

describe("Behavioral Matrix (JS to Native Contract)", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    store.reset();
    _resetSetupStateForTesting();

    mockNativeQueue = [];
    mockNativeOrder = [];
    mockNativeIndex = -1;
    mockNativeRepeatMode = RepeatMode.None;
    mockAutoplayReqId = null;
    mockPendingAutoplay = null;
    mockWaitingForNext = false;

    await TrackPlayer.setup();
  });

  describe("Playback & Queue", () => {
    it("play and pause reflect PlaybackState and isPlaying", () => {
      TrackPlayer.play();
      expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Ready);
      expect(store.getIsPlayingSnapshot()).toBe(true);

      TrackPlayer.pause();
      expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Ready);
      expect(store.getIsPlayingSnapshot()).toBe(false);
    });

    it("next advances and stops at end when repeat none", () => {
      const endedListener = jest.fn();
      TrackPlayer.addEventListener(Event.PlaybackEnded, endedListener);

      TrackPlayer.setQueue([
        { id: "1", uri: "test1.mp3" },
        { id: "2", uri: "test2.mp3" },
      ]);
      TrackPlayer.skipTo(0);

      TrackPlayer.next();
      expect(store.getNowPlayingSnapshot()).toBe(1);

      TrackPlayer.next();
      expect(store.getNowPlayingSnapshot()).toBe(1);
      expect(endedListener).toHaveBeenCalled();
    });

    it("next wraps around when repeat queue", () => {
      TrackPlayer.setQueue([
        { id: "1", uri: "test1.mp3" },
        { id: "2", uri: "test2.mp3" },
      ]);
      TrackPlayer.skipTo(1);
      TrackPlayer.setRepeatMode(RepeatMode.Queue);

      TrackPlayer.next();
      expect(store.getNowPlayingSnapshot()).toBe(0);
    });
  });

  describe("Autoplay Contract", () => {
    it("requests autoplay on last track in playback order (even when shuffled) and keeps queue clean until promotion", () => {
      const queue: Track[] = [
        { id: "a", uri: "a.mp3" },
        { id: "b", uri: "b.mp3" },
        { id: "c", uri: "c.mp3" },
      ];
      const recommended: Track = { id: "rec-1", uri: "rec1.mp3" };
      const requested = jest.fn((evt) => {
        if (requested.mock.calls.length === 1) {
          // Queue must not yet include recommended track
          expect(evt.queue).toHaveLength(3);
          expect(evt.lastTrack?.id).toBe("a");
          evt.setAutoplayTrack(recommended);
          // Calling twice is a no-op (single-use closure)
          evt.setAutoplayTrack({ id: "ignored", uri: "ignored.mp3" });
        } else {
          // After promotion, autoplay fires again for the new last track
          expect(evt.queue).toHaveLength(4);
          expect(evt.lastTrack?.id).toBe("rec-1");
        }
      });

      const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, requested);

      TrackPlayer.setQueue(queue, { startIndex: 1 });
      TrackPlayer.setShuffleMode(true); // current (1) pinned first -> order [1, 2, 0], so "a" (0) is LAST
      expect(store.getPlaybackOrderSnapshot()).toEqual([1, 2, 0]);
      expect(store.getNowPlayingSnapshot()).toBe(1);
      TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
      expect(requested).not.toHaveBeenCalled();

      TrackPlayer.skipTo(0); // now enter the last track in playback order
      expect(requested).toHaveBeenCalledTimes(1);
      // Logical queue still has 3 items while preloading
      expect(store.getQueueSnapshot()).toHaveLength(3);

      // Manual next() promotes preloaded recommended track immediately
      TrackPlayer.next();
      expect(store.getQueueSnapshot()).toHaveLength(4);
      expect(store.getQueueSnapshot()[3].id).toBe("rec-1");
      sub.remove();
    });

    it("waits when next() is pressed before setAutoplayTrack responds, then plays immediately", () => {
      let respond: ((t: Track | null) => void) | null = null;
      const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, (evt) => {
        respond = evt.setAutoplayTrack;
      });

      TrackPlayer.setQueue([{ id: "1", uri: "1.mp3" }]);
      TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
      TrackPlayer.skipTo(0);

      TrackPlayer.next();
      expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Buffering);

      respond!({ id: "rec-late", uri: "rec-late.mp3" });
      expect(store.getQueueSnapshot()).toHaveLength(2);
      expect(store.getQueueSnapshot()[1].id).toBe("rec-late");
      sub.remove();
    });

    it("cancels pending autoplay when repeat mode changes away from Autoplay", () => {
      let savedCallback: ((t: Track | null) => void) | null = null;
      const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, (evt) => {
        savedCallback = evt.setAutoplayTrack;
      });

      TrackPlayer.setQueue([{ id: "1", uri: "1.mp3" }]);
      TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
      TrackPlayer.skipTo(0);

      TrackPlayer.setRepeatMode(RepeatMode.None);
      savedCallback!({ id: "stale", uri: "stale.mp3" });

      TrackPlayer.next();
      expect(store.getQueueSnapshot()).toHaveLength(1);
      sub.remove();
    });
  });

  describe("Read-only store integrity for mode commands", () => {
    it("shuffle and repeat commands do not optimistically mutate the store without native events", () => {
      const ExpoTrackPlayerModule = require("../ExpoTrackPlayerModule");
      const originalSetShuffleMode = ExpoTrackPlayerModule.setShuffleMode;
      const originalSetRepeatMode = ExpoTrackPlayerModule.setRepeatMode;

      ExpoTrackPlayerModule.setShuffleMode = jest.fn();
      ExpoTrackPlayerModule.setRepeatMode = jest.fn();

      const initialShuffle = store.getShuffleModeSnapshot();
      const initialRepeat = store.getRepeatModeSnapshot();

      TrackPlayer.setShuffleMode(!initialShuffle);
      TrackPlayer.setRepeatMode(
        initialRepeat === RepeatMode.None ? RepeatMode.Queue : RepeatMode.None,
      );

      expect(store.getShuffleModeSnapshot()).toBe(initialShuffle);
      expect(store.getRepeatModeSnapshot()).toBe(initialRepeat);

      ExpoTrackPlayerModule.setShuffleMode = originalSetShuffleMode;
      ExpoTrackPlayerModule.setRepeatMode = originalSetRepeatMode;
    });
  });
});
