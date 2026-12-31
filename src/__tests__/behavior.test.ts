import { _resetSetupStateForTesting, TrackPlayer } from "../ExpoTrackPlayer";
import { store } from "../state/store";
import { Event, PlaybackState, RepeatMode, type Track } from "../types";
import { WebTrackPlayer } from "../web/WebTrackPlayer";

let mockWebPlayer: WebTrackPlayer;

jest.mock("../ExpoTrackPlayerModule", () => {
  const { WebTrackPlayer: RealWebTrackPlayer } = require("../web/WebTrackPlayer");
  mockWebPlayer = new RealWebTrackPlayer();
  return mockWebPlayer;
});

describe("Behavioral Integration (TrackPlayer <-> real WebTrackPlayer)", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockWebPlayer.destroy();
    store.reset();
    _resetSetupStateForTesting();
    await TrackPlayer.setup();
  });

  afterEach(() => {
    mockWebPlayer.destroy();
    _resetSetupStateForTesting();
    store.reset();
  });

  describe("Playback & Queue", () => {
    it("stop() is non-destructive (keeps queue & sleep timer, seeks to 0)", () => {
      TrackPlayer.setQueue([
        { id: "1", uri: "test1.mp3" },
        { id: "2", uri: "test2.mp3" },
      ]);
      TrackPlayer.setSleepTimer({ afterTracks: 2 });
      TrackPlayer.skipTo(1);

      TrackPlayer.stop();

      expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Ready);
      expect(store.getIsPlayingSnapshot()).toBe(false);
      expect(store.getQueueSnapshot().map((t) => t.id)).toEqual(["1", "2"]);
      expect(store.getNowPlayingSnapshot()).toBe(1);
      expect(store.getSleepTimerSnapshot()).toEqual({ mode: "tracks", remainingTracks: 2 });
    });

    it("setQueue emits reason 'add' from empty, 'replace' when non-empty, 'clear' when empty", () => {
      const reasons: string[] = [];
      const sub = TrackPlayer.addEventListener(Event.QueueChanged, (e) => reasons.push(e.reason));

      TrackPlayer.setQueue([{ id: "1", uri: "1.mp3" }]);
      TrackPlayer.setQueue([{ id: "2", uri: "2.mp3" }]);
      TrackPlayer.setQueue([]);

      expect(reasons).toEqual(["add", "replace", "clear"]);
      sub.remove();
    });

    it("next advances and stops at end with RepeatMode.None, wraps on RepeatMode.Queue", () => {
      const endedListener = jest.fn();
      const sub = TrackPlayer.addEventListener(Event.PlaybackEnded, endedListener);

      TrackPlayer.setQueue([
        { id: "1", uri: "test1.mp3" },
        { id: "2", uri: "test2.mp3" },
      ]);
      TrackPlayer.skipTo(0);

      TrackPlayer.next();
      expect(store.getNowPlayingSnapshot()).toBe(1);

      // At end with RepeatMode.None, WebTrackPlayer next() does not wrap or advance
      TrackPlayer.next();
      expect(store.getNowPlayingSnapshot()).toBe(1);
      expect(endedListener).not.toHaveBeenCalled();

      TrackPlayer.setRepeatMode(RepeatMode.Queue);
      TrackPlayer.next();
      expect(store.getNowPlayingSnapshot()).toBe(0);

      sub.remove();
    });

    it("shuffle pins current track first and repeat/shuffle do not mutate store without events", () => {
      TrackPlayer.setQueue(
        [
          { id: "a", uri: "a.mp3" },
          { id: "b", uri: "b.mp3" },
          { id: "c", uri: "c.mp3" },
        ],
        { startIndex: 1 },
      );
      TrackPlayer.setShuffleMode(true);
      const order = store.getPlaybackOrderSnapshot();
      expect(order[0]).toBe(1);
      expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2]);
      expect(store.getNowPlayingSnapshot()).toBe(1);

      // Spy out setRepeatMode/setShuffleMode without emitting -> store must stay untouched
      const origShuffle = mockWebPlayer.setShuffleMode.bind(mockWebPlayer);
      const origRepeat = mockWebPlayer.setRepeatMode.bind(mockWebPlayer);
      mockWebPlayer.setShuffleMode = jest.fn();
      mockWebPlayer.setRepeatMode = jest.fn();
      try {
        TrackPlayer.setShuffleMode(false);
        TrackPlayer.setRepeatMode(RepeatMode.Queue);
        expect(store.getShuffleModeSnapshot()).toBe(true);
        expect(store.getRepeatModeSnapshot()).toBe(RepeatMode.None);
      } finally {
        mockWebPlayer.setShuffleMode = origShuffle;
        mockWebPlayer.setRepeatMode = origRepeat;
      }
    });
  });

  describe("Autoplay Contract", () => {
    it("requests autoplay on last track in playback order (even shuffled) and keeps queue clean until promotion", () => {
      const queue: Track[] = [
        { id: "a", uri: "a.mp3" },
        { id: "b", uri: "b.mp3" },
        { id: "c", uri: "c.mp3" },
      ];
      const recommended: Track = { id: "rec-1", uri: "rec1.mp3" };
      const requested = jest.fn((evt) => {
        if (requested.mock.calls.length === 1) {
          expect(evt.queue).toHaveLength(3);
          evt.setAutoplayTrack(recommended);
          // Single-use closure: second call is ignored
          evt.setAutoplayTrack({ id: "ignored", uri: "ignored.mp3" });
        } else {
          expect(evt.queue).toHaveLength(4);
          expect(evt.lastTrack?.id).toBe("rec-1");
        }
      });

      const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, requested);

      TrackPlayer.setQueue(queue, { startIndex: 1 });
      TrackPlayer.setShuffleMode(true);
      const lastIndex = store.getPlaybackOrderSnapshot()[2];
      TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
      expect(requested).not.toHaveBeenCalled();

      TrackPlayer.skipTo(lastIndex);
      expect(requested).toHaveBeenCalledTimes(1);
      expect(store.getQueueSnapshot()).toHaveLength(3);
      expect(store.getAutoplayTrackSnapshot()?.id).toBe("rec-1");

      // Manual next() promotes preloaded recommended track immediately
      TrackPlayer.next();
      expect(store.getQueueSnapshot()).toHaveLength(4);
      expect(store.getQueueSnapshot()[3].id).toBe("rec-1");
      expect(store.getNowPlayingSnapshot()).toBe(3);
      expect(requested).toHaveBeenCalledTimes(2);
      sub.remove();
    });

    it("waits when next() is pressed before setAutoplayTrack responds, then promotes and plays", () => {
      let respond: ((t: Track | null) => void) | null = null;
      const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, (evt) => {
        respond = evt.setAutoplayTrack;
      });

      TrackPlayer.setQueue([{ id: "1", uri: "1.mp3" }]);
      TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
      TrackPlayer.skipTo(0);

      TrackPlayer.next();
      expect(store.getPlaybackStateSnapshot()).toBe(PlaybackState.Buffering);
      expect(respond).not.toBeNull();

      respond?.({ id: "rec-late", uri: "rec-late.mp3" });
      expect(store.getQueueSnapshot()).toHaveLength(2);
      expect(store.getQueueSnapshot()[1].id).toBe("rec-late");
      expect(store.getNowPlayingSnapshot()).toBe(1);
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
      expect(savedCallback).not.toBeNull();
      savedCallback?.({ id: "stale", uri: "stale.mp3" });

      TrackPlayer.next();
      expect(store.getQueueSnapshot()).toHaveLength(1);
      expect(store.getNowPlayingSnapshot()).toBe(0);
      sub.remove();
    });
  });
});
