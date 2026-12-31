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
  INTERNAL_TRACK_SOURCE_REQUESTED,
  INTERNAL_VOLUME_CHANGED,
} from "../types/events";
import { PlaybackState, RemoteCommand, RepeatMode } from "../types/options";
import {
  classifyMediaError,
  HtmlAudioEngine,
  isAbortError,
  safeDuration,
} from "../web/engines/HtmlAudioEngine";
import { MediaSessionController } from "../web/MediaSessionController";
import {
  IcyByteDeinterleaver,
  parseIcyPayload,
  WebIcyMetadataExtractor,
} from "../web/utils/WebIcyMetadataExtractor";
import { WebTrackPlayer } from "../web/WebTrackPlayer";

class MockAudio {
  static instances: MockAudio[] = [];
  static nextPlayResult: (() => Promise<void> | undefined) | null = null;

  src = "";
  preload = "";
  preservesPitch = false;
  volume = 1;
  playbackRate = 1;
  duration = NaN;
  readyState = 0;
  ended = false;
  error: MediaError | null = null;
  buffered: { length: number; start: (index: number) => number; end: (index: number) => number } = {
    length: 0,
    start: () => 0,
    end: () => 0,
  };
  throwOnCurrentTime = false;
  private _currentTime = 0;
  private listeners = new Map<string, Set<EventListener>>();

  load = jest.fn(() => {
    this.readyState = 0;
    this.ended = false;
    this.error = null;
    this._currentTime = 0;
  });
  pause = jest.fn();
  removeAttribute = jest.fn((name: string) => {
    if (name === "src") {
      this.src = "";
      this.readyState = 0;
      this.duration = NaN;
      this.ended = false;
      this.error = null;
      this.buffered = { length: 0, start: () => 0, end: () => 0 };
    }
  });
  play = jest.fn(() => {
    if (MockAudio.nextPlayResult) {
      return MockAudio.nextPlayResult();
    }
    if (!this.src || this.error !== null) {
      return Promise.reject(Object.assign(new Error("no source"), { name: "NotSupportedError" }));
    }
    return Promise.resolve();
  });

  constructor() {
    MockAudio.instances.push(this);
  }

  get currentTime(): number {
    return this._currentTime;
  }

  set currentTime(val: number) {
    if (this.throwOnCurrentTime) {
      throw new Error("seek failed");
    }
    if (!Number.isFinite(val)) {
      return;
    }
    const max = Number.isFinite(this.duration) && this.duration >= 0 ? this.duration : Infinity;
    this._currentTime = Math.max(0, Math.min(val, max));
  }

  addEventListener(event: string, handler: EventListener): void {
    const set = this.listeners.get(event) ?? new Set<EventListener>();
    set.add(handler);
    this.listeners.set(event, set);
  }

  removeEventListener(event: string, handler: EventListener): void {
    this.listeners.get(event)?.delete(handler);
  }

  dispatch(event: string): void {
    if (event === "loadedmetadata" && this.readyState < 1) {
      this.readyState = 1;
      if (!Number.isFinite(this.duration)) {
        this.duration = 120;
      }
    }
    if (event === "canplay" && this.readyState < 3) {
      this.readyState = 3;
      if (!Number.isFinite(this.duration)) {
        this.duration = 120;
      }
    }
    const ev = new Event(event);
    Object.defineProperty(ev, "target", { value: this });
    this.listeners.get(event)?.forEach((handler) => handler(ev));
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

describe("WebTrackPlayer & Web Helpers Comprehensive Tests", () => {
  const originalAudio = (globalThis as { Audio?: typeof Audio }).Audio;
  const originalFetch = globalThis.fetch;
  const originalMediaMetadata = (globalThis as { MediaMetadata?: unknown }).MediaMetadata;

  beforeEach(() => {
    MockAudio.instances = [];
    MockAudio.nextPlayResult = null;
  });

  afterEach(() => {
    jest.useRealTimers();
    (globalThis as { Audio?: typeof Audio }).Audio = originalAudio;
    globalThis.fetch = originalFetch;
    (globalThis as { MediaMetadata?: unknown }).MediaMetadata = originalMediaMetadata;
  });

  const installMockAudio = () => {
    (globalThis as { Audio?: unknown }).Audio = MockAudio;
  };

  const makeStreamResponse = (
    metaint: string | null,
    chunks: (Uint8Array | undefined)[],
    options: { ok?: boolean; hasBody?: boolean; signal?: AbortSignal } = {},
  ) => {
    let idx = 0;
    const reader = {
      read: jest.fn(async () => {
        if (options.signal?.aborted) {
          throw Object.assign(new Error("aborted"), { name: "AbortError" });
        }
        if (idx >= chunks.length) {
          return { done: true, value: undefined };
        }
        return { done: false, value: chunks[idx++] };
      }),
      cancel: jest.fn().mockResolvedValue(undefined),
    };
    return {
      ok: options.ok ?? true,
      headers: {
        get: (name: string) => (name.toLowerCase() === "icy-metaint" ? metaint : null),
      },
      body: options.hasBody === false ? null : { getReader: () => reader },
      _reader: reader,
    };
  };

  const flushPromises = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve();
    }
  };

  test("safeDuration, classifyMediaError, and isAbortError handle edge cases", () => {
    expect(safeDuration(NaN)).toBe(0);
    expect(safeDuration(Infinity)).toBe(0);
    expect(safeDuration(-5)).toBe(0);
    expect(safeDuration(123.4)).toBe(123.4);

    expect(classifyMediaError(null)).toBe("unknown");
    expect(classifyMediaError({ code: 2 } as MediaError)).toBe("network");
    expect(classifyMediaError({ code: 3 } as MediaError)).toBe("decoding");
    expect(classifyMediaError({ code: 4 } as MediaError)).toBe("decoding");
    expect(classifyMediaError({ code: 99 } as MediaError)).toBe("unknown");

    expect(isAbortError({ name: "AbortError" })).toBe(true);
    expect(isAbortError({ name: "NotAllowedError" })).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  test("WebTrackPlayer keeps currentIndex aligned across insert/remove/move and keeps queue on stop", () => {
    jest.useFakeTimers();
    const player = new WebTrackPlayer();
    const queueEvents: {
      reason: string;
      currentIndex: number;
      tracks: { id: string }[];
      playbackOrder: number[];
    }[] = [];
    const sleepStates: unknown[] = [];
    player.addListener(INTERNAL_QUEUE_CHANGED, (evt) => queueEvents.push(evt as never));
    player.addListener(INTERNAL_SLEEP_TIMER_CHANGED, (evt) =>
      sleepStates.push((evt as { timer: unknown }).timer),
    );

    player.setQueue([
      { id: "a", uri: "a.mp3" },
      { id: "b", uri: "b.mp3" },
      { id: "c", uri: "c.mp3" },
    ]);
    player.skipTo(1);
    player.insertTrack(0, { id: "x", uri: "x.mp3" });
    expect(queueEvents[queueEvents.length - 1].currentIndex).toBe(2);
    player.moveTrack(2, 0);
    expect(queueEvents[queueEvents.length - 1].currentIndex).toBe(0);
    player.removeTrack(1);

    const last = queueEvents[queueEvents.length - 1];
    expect(last.tracks.map((t) => t.id)).toEqual(["b", "a", "c"]);
    expect(last.currentIndex).toBe(0);
    expect(last.playbackOrder).toEqual([0, 1, 2]);

    player.setSleepTimer(30);
    player.stop();
    // Non-destructive stop() keeps queue and sleep timer intact; clearQueue() wipes both.
    expect(queueEvents[queueEvents.length - 1].tracks.map((t) => t.id)).toEqual(["b", "a", "c"]);
    expect((sleepStates[sleepStates.length - 1] as { mode: string }).mode).toBe("duration");
    player.clearQueue();
    const cleared = queueEvents[queueEvents.length - 1];
    expect(cleared.reason).toBe("clear");
    expect(cleared.tracks).toEqual([]);
    expect(cleared.currentIndex).toBe(-1);
    expect(sleepStates[sleepStates.length - 1]).toBeNull();
  });

  test("WebTrackPlayer emits trackChanged with reason moved when moveTrack shifts active index", () => {
    const player = new WebTrackPlayer();
    const events: string[] = [];
    player.addListener(INTERNAL_QUEUE_CHANGED, (evt) => {
      events.push(`queue:${(evt as { reason: string }).reason}`);
    });
    player.addListener(INTERNAL_TRACK_CHANGED, (evt) => {
      const e = evt as { track: number; reason: string };
      events.push(`track:${e.track}:${e.reason}`);
    });

    player.setQueue([
      { id: "a", uri: "a.mp3" },
      { id: "b", uri: "b.mp3" },
      { id: "c", uri: "c.mp3" },
      { id: "d", uri: "d.mp3" },
    ]);
    player.skipTo(1); // "b"
    events.length = 0;

    // Moving the active track itself (1 -> 3) emits queueChanged before trackChanged(3, "moved")
    player.moveTrack(1, 3);
    expect(events).toEqual(["queue:move", "track:3:moved"]);

    // Moving another track across the active track (0 -> 3) shifts "b" from 3 -> 2
    events.length = 0;
    player.moveTrack(0, 3);
    expect(events).toEqual(["queue:move", "track:2:moved"]);

    // Moving tracks that do not affect the active index (0 -> 1) does not emit trackChanged
    events.length = 0;
    player.moveTrack(0, 1);
    expect(events).toEqual(["queue:move"]);

    // Inserting before the active track (index 2) shifts it to index 3
    events.length = 0;
    player.insertTrack(0, { id: "pre", uri: "pre.mp3" });
    expect(events).toEqual(["queue:insert", "track:3:moved"]);

    // Inserting after the active track does not emit trackChanged
    events.length = 0;
    player.insertTrack(4, { id: "post", uri: "post.mp3" });
    expect(events).toEqual(["queue:insert"]);

    // Removing before the active track (index 3) shifts it to index 2
    events.length = 0;
    player.removeTrack(0);
    expect(events).toEqual(["queue:remove", "track:2:removed"]);

    // Replacing strictly before the active track with more items shifts index 2 -> 3
    events.length = 0;
    player.replaceTracks(0, 1, [
      { id: "r1", uri: "r1.mp3" },
      { id: "r2", uri: "r2.mp3" },
    ]);
    expect(events).toEqual(["queue:replace", "track:3:replaced"]);

    // Replacing the active track at the same index still emits trackChanged("replaced")
    events.length = 0;
    player.replaceTrack(3, { id: "active-new", uri: "active-new.mp3" });
    expect(events).toEqual(["queue:replace", "track:3:replaced"]);
  });

  test("WebTrackPlayer reloads audio engine on active replace/remove preserving play state", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const activeAudio = () =>
      MockAudio.instances.find((inst) => inst.listenerCount("playing") > 0) ??
      MockAudio.instances[0];

    player.setQueue([
      { id: "t1", uri: "https://example.com/1.mp3", title: "One" },
      { id: "t2", uri: "https://example.com/2.mp3", title: "Two" },
    ]);
    player.skipTo(0);
    activeAudio().dispatch("playing");
    activeAudio().load.mockClear();
    activeAudio().play.mockClear();

    // Replacing active track while playing loads new URI and resumes playback
    player.replaceTrack(0, { id: "t1-new", uri: "https://example.com/1-new.mp3", title: "New" });
    expect(activeAudio().src).toBe("https://example.com/1-new.mp3");
    expect(activeAudio().load).toHaveBeenCalledTimes(1);
    expect(activeAudio().play).toHaveBeenCalledTimes(1);

    // Removing active track while playing promotes/loads fallback track and resumes playback
    MockAudio.instances.forEach((inst) => inst.play.mockClear());
    player.removeTrack(0);
    expect(activeAudio().src).toBe("https://example.com/2.mp3");
    expect(activeAudio().play).toHaveBeenCalledTimes(1);
  });

  test("WebTrackPlayer keeps paused state on active replace/remove and resets to idle when replaceTracks empties queue", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const activeAudio = () =>
      MockAudio.instances.find((inst) => inst.listenerCount("playing") > 0) ??
      MockAudio.instances[0];
    const states: PlaybackState[] = [];
    const playingEvents: boolean[] = [];
    const queueEvents: { reason: string; tracks: { id: string }[] }[] = [];

    player.addListener(INTERNAL_STATE_CHANGED, (e) =>
      states.push((e as { state: PlaybackState }).state),
    );
    player.addListener(INTERNAL_IS_PLAYING_CHANGED, (e) =>
      playingEvents.push((e as { isPlaying: boolean }).isPlaying),
    );
    player.addListener(INTERNAL_QUEUE_CHANGED, (e) =>
      queueEvents.push(e as { reason: string; tracks: { id: string }[] }),
    );

    player.setQueue([
      { id: "t1", uri: "https://example.com/1.mp3", title: "One" },
      { id: "t2", uri: "https://example.com/2.mp3", title: "Two" },
    ]);
    player.skipTo(0);
    activeAudio().dispatch("playing");
    activeAudio().ended = false;
    activeAudio().dispatch("pause");
    expect(playingEvents[playingEvents.length - 1]).toBe(false);

    // Replacing active track while paused loads new URI without calling play()
    MockAudio.instances.forEach((inst) => inst.play.mockClear());
    player.replaceTrack(0, { id: "t1-new", uri: "https://example.com/1-new.mp3", title: "New" });
    expect(activeAudio().src).toBe("https://example.com/1-new.mp3");
    expect(activeAudio().play).not.toHaveBeenCalled();

    // Removing active track while paused loads fallback track without calling play()
    MockAudio.instances.forEach((inst) => inst.play.mockClear());
    player.removeTrack(0);
    expect(activeAudio().src).toBe("https://example.com/2.mp3");
    expect(activeAudio().play).not.toHaveBeenCalled();

    // Replacing all remaining tracks with [] stops playback, emits idle, and empties queue
    activeAudio().dispatch("playing");
    expect(playingEvents[playingEvents.length - 1]).toBe(true);
    player.replaceTracks(0, 1, []);
    expect(playingEvents[playingEvents.length - 1]).toBe(false);
    expect(states[states.length - 1]).toBe(PlaybackState.Idle);
    expect(queueEvents[queueEvents.length - 1]).toEqual({
      reason: "replace",
      tracks: [],
      playbackOrder: [],
      currentIndex: -1,
    });

    // clearQueue() and setQueue([]) emit currentIndex: -1, isPlaying: false, and Idle
    player.setQueue([{ id: "t3", uri: "https://example.com/3.mp3" }]);
    player.skipTo(0);
    activeAudio().dispatch("playing");
    player.clearQueue();
    expect(playingEvents[playingEvents.length - 1]).toBe(false);
    expect(states[states.length - 1]).toBe(PlaybackState.Idle);
    expect(queueEvents[queueEvents.length - 1]).toEqual({
      reason: "clear",
      tracks: [],
      playbackOrder: [],
      currentIndex: -1,
    });

    player.setQueue([{ id: "t4", uri: "https://example.com/4.mp3" }]);
    player.skipTo(0);
    activeAudio().dispatch("playing");
    player.setQueue([]);
    expect(playingEvents[playingEvents.length - 1]).toBe(false);
    expect(states[states.length - 1]).toBe(PlaybackState.Idle);
    expect(queueEvents[queueEvents.length - 1]).toEqual({
      reason: "clear",
      tracks: [],
      playbackOrder: [],
      currentIndex: -1,
    });
  });

  test("WebTrackPlayer emits volume and playback speed changes with clamping", () => {
    const player = new WebTrackPlayer();
    const volumes: number[] = [];
    const speeds: number[] = [];
    player.addListener(INTERNAL_VOLUME_CHANGED, (e) =>
      volumes.push((e as { volume: number }).volume),
    );
    player.addListener(INTERNAL_PLAYBACK_SPEED_CHANGED, (e) =>
      speeds.push((e as { speed: number }).speed),
    );

    player.setVolume(2); // clamps to 1 (unchanged from default 1 -> no emit)
    player.setVolume(-1);
    player.setVolume(0.5);
    player.setVolume(0.5); // unchanged -> no emit
    expect(volumes).toEqual([0, 0.5]);

    player.setPlaybackSpeed(5);
    player.setPlaybackSpeed(0.01);
    player.setPlaybackSpeed(1.25);
    player.setPlaybackSpeed(1.25); // unchanged -> no emit
    expect(speeds).toEqual([2, 0.1, 1.25]);
  });

  test("WebTrackPlayer Autoplay waits on next() when requested, promotes preloaded track on next(), and ignores stale requestId", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    let lastReq: { requestId: string; currentIndex: number } | null = null;
    const transitions: { track: number; reason: string }[] = [];
    const states: PlaybackState[] = [];

    player.addListener(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (evt) => {
      lastReq = evt as { requestId: string; currentIndex: number };
    });
    player.addListener(INTERNAL_TRACK_CHANGED, (evt) => {
      transitions.push(evt as { track: number; reason: string });
    });
    player.addListener(INTERNAL_STATE_CHANGED, (evt) => {
      states.push(evt.state);
    });

    player.setQueue([
      { id: "1", uri: "1.mp3" },
      { id: "2", uri: "2.mp3" },
    ]);
    player.setRepeatMode(RepeatMode.Autoplay);
    player.skipTo(1);

    expect(lastReq).not.toBeNull();
    const req1 = lastReq!.requestId;

    // Waiting-for-next path: stale requestId ignored, valid resolve promotes immediately
    player.setAutoplayTrack("stale-id", { id: "bad", uri: "bad.mp3" });
    player.next();
    expect(states[states.length - 1]).toBe(PlaybackState.Buffering);
    expect(transitions.some((t) => t.reason === "autoplay")).toBe(false);

    player.setAutoplayTrack(req1, { id: "rec1", uri: "rec1.mp3" });
    expect(transitions[transitions.length - 1]).toEqual({ track: 2, reason: "autoplay" });

    // Preloaded promotion path: resolve BEFORE calling next()
    const req2 = lastReq!.requestId;
    expect(req2).not.toBe(req1);
    player.setAutoplayTrack(req2, { id: "rec2", uri: "rec2.mp3" });
    player.next();
    expect(transitions[transitions.length - 1]).toEqual({ track: 3, reason: "autoplay" });
    player.destroy();
  });

  test("WebTrackPlayer sleep timer triggers cleanly and clearSleepTimer cancels it", () => {
    jest.useFakeTimers();
    const player = new WebTrackPlayer();
    const onTimer = jest.fn();
    player.addListener(INTERNAL_SLEEP_TIMER_COMPLETE, onTimer);

    player.setSleepTimer(5);
    jest.advanceTimersByTime(5000);
    expect(onTimer).toHaveBeenCalledTimes(1);

    player.setSleepTimer(5);
    player.clearSleepTimer();
    jest.advanceTimersByTime(5000);
    expect(onTimer).toHaveBeenCalledTimes(1);
  });

  test("WebTrackPlayer emits PlaybackEnded when declining Autoplay while waiting on next()", () => {
    const player = new WebTrackPlayer();
    let reqId = "";
    const ended = jest.fn();

    player.addListener(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (evt) => {
      reqId = (evt as { requestId: string }).requestId;
    });
    player.addListener(INTERNAL_PLAYBACK_ENDED, ended);

    player.setQueue([{ id: "only", uri: "only.mp3" }]);
    player.setRepeatMode(RepeatMode.Autoplay);
    player.skipTo(0);

    player.next();
    player.setAutoplayTrack(reqId, null);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  test("WebTrackPlayer handles missing error listener cleanly when an error fires", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    player.setQueue([{ id: "err", uri: "https://example.com/err.mp3" }]);
    const audio = MockAudio.instances[0];
    audio.error = { code: 2, message: "network down" } as MediaError;
    expect(() => audio.dispatch("error")).not.toThrow();
    player.destroy();
  });

  test("MediaSessionController registers all commands, uses configured intervals, and reasserts once", () => {
    const handlers = new Map<string, ((details: MediaSessionActionDetails) => void) | null>();
    const session = {
      metadata: null as unknown,
      playbackState: "none",
      setActionHandler: jest.fn(
        (action: string, handler: ((d: MediaSessionActionDetails) => void) | null) => {
          if (action === "stop") {
            throw new Error("unsupported");
          }
          handlers.set(action, handler);
        },
      ),
      setPositionState: jest.fn(),
    };
    const emit = jest.fn();
    const actions = {
      play: jest.fn(),
      pause: jest.fn(),
      stop: jest.fn(),
      next: jest.fn(),
      previous: jest.fn(),
      seekTo: jest.fn(),
      seekRelative: jest.fn(),
      emit,
    };

    const controller = new MediaSessionController(actions, session);
    controller.setCommands({
      capabilities: [
        RemoteCommand.PlayPause,
        RemoteCommand.Stop,
        RemoteCommand.Next,
        RemoteCommand.Previous,
        RemoteCommand.Seek,
        RemoteCommand.JumpForward,
        RemoteCommand.JumpBackward,
      ],
      forwardInterval: 30,
      backwardInterval: 10,
    });

    handlers.get("play")?.({} as MediaSessionActionDetails);
    handlers.get("pause")?.({} as MediaSessionActionDetails);
    handlers.get("nexttrack")?.({} as MediaSessionActionDetails);
    handlers.get("previoustrack")?.({} as MediaSessionActionDetails);
    handlers.get("seekto")?.({ seekTime: 42 } as MediaSessionActionDetails);
    handlers.get("seekforward")?.({} as MediaSessionActionDetails);
    handlers.get("seekbackward")?.({} as MediaSessionActionDetails);

    expect(emit).toHaveBeenCalledWith(INTERNAL_REMOTE_PLAY);
    expect(emit).toHaveBeenCalledWith(INTERNAL_REMOTE_PAUSE);
    expect(emit).toHaveBeenCalledWith(INTERNAL_REMOTE_NEXT);
    expect(emit).toHaveBeenCalledWith(INTERNAL_REMOTE_PREVIOUS);
    expect(emit).toHaveBeenCalledWith(INTERNAL_REMOTE_SEEK, { position: 42 });
    expect(emit).toHaveBeenCalledWith(INTERNAL_REMOTE_FORWARD, { interval: 30 });
    expect(emit).toHaveBeenCalledWith(INTERNAL_REMOTE_BACKWARD, { interval: 10 });
    expect(emit).not.toHaveBeenCalledWith(INTERNAL_REMOTE_STOP);

    // position state skips invalid duration and clamps position
    controller.updatePositionState({ duration: 0, position: 5, playbackRate: 1 });
    expect(session.setPositionState).not.toHaveBeenCalled();
    controller.updatePositionState({ duration: 100, position: 150, playbackRate: 1 });
    expect(session.setPositionState).toHaveBeenCalledWith({
      duration: 100,
      position: 100,
      playbackRate: 1,
    });

    // reassertOnce only runs once until destroy
    const callCount = session.setActionHandler.mock.calls.length;
    controller.reassertOnce();
    const afterFirst = session.setActionHandler.mock.calls.length;
    expect(afterFirst).toBeGreaterThan(callCount);
    controller.reassertOnce();
    expect(session.setActionHandler.mock.calls.length).toBe(afterFirst);

    controller.destroy();
    expect(session.playbackState).toBe("none");
    expect(session.metadata).toBeNull();
  });

  test("IcyByteDeinterleaver parses split chunks, empty length=0 frames, and ignores non-image StreamUrl", () => {
    const payloads: string[] = [];
    const metaint = 4;
    const rawMeta =
      "StreamTitle='Artist Name - Song Title';StreamUrl='https://example.com/station';";
    const paddedLen = Math.ceil(rawMeta.length / 16) * 16;
    const metaBytes = new Uint8Array(paddedLen);
    metaBytes.set(new TextEncoder().encode(rawMeta));

    // Frame 1: length = 0 (no metadata), Frame 2: real metadata
    const frame = new Uint8Array(metaint + 1 + metaint + 1 + paddedLen);
    frame.set([1, 2, 3, 4], 0);
    frame[metaint] = 0;
    frame.set([5, 6, 7, 8], metaint + 1);
    frame[metaint * 2 + 1] = paddedLen / 16;
    frame.set(metaBytes, metaint * 2 + 2);

    const deinterleaver = new IcyByteDeinterleaver(metaint, (raw) => payloads.push(raw));
    for (let i = 0; i < frame.length; i += 3) {
      deinterleaver.push(frame.slice(i, i + 3));
    }

    expect(payloads).toHaveLength(1);
    const parsed = parseIcyPayload(payloads[0]);
    expect(parsed?.artist).toBe("Artist Name");
    expect(parsed?.title).toBe("Song Title");
    expect(parsed?.url).toBe("https://example.com/station");
    expect(parsed?.artwork).toBeUndefined();

    expect(parseIcyPayload("")).toBeNull();
    expect(parseIcyPayload("NoValidFields=true;")).toBeNull();
    expect(parseIcyPayload("StreamTitle='OnlyTitle';")).toEqual({
      title: "OnlyTitle",
      artist: undefined,
      artwork: undefined,
      url: undefined,
      raw: "StreamTitle='OnlyTitle';",
    });
    expect(
      parseIcyPayload(
        "StreamTitle='Artist - Song';StreamUrl='https://example.com/cover.jpg?size=large#top';",
      ),
    ).toEqual({
      title: "Song",
      artist: "Artist",
      artwork: "https://example.com/cover.jpg?size=large#top",
      url: "https://example.com/cover.jpg?size=large#top",
      raw: "StreamTitle='Artist - Song';StreamUrl='https://example.com/cover.jpg?size=large#top';",
    });
  });

  test("HtmlAudioEngine handles lifecycle, preload promotion, clamping, errors, and events", async () => {
    // Without Audio global all methods are safe no-ops
    (globalThis as { Audio?: unknown }).Audio = undefined;
    const noopCallbacks = {
      onStateChange: jest.fn(),
      onEnded: jest.fn(),
      onTimeUpdate: jest.fn(),
      onError: jest.fn(),
    };
    const noopEngine = new HtmlAudioEngine(noopCallbacks);
    expect(noopEngine.currentTime).toBe(0);
    expect(noopEngine.duration).toBe(0);
    noopEngine.load("a.mp3", true);
    noopEngine.preload("b.mp3");
    noopEngine.play();
    noopEngine.pause();
    noopEngine.stop();
    noopEngine.seekTo(10);
    noopEngine.setVolume(0.5);
    noopEngine.setPlaybackSpeed(1.5);
    noopEngine.destroy();

    // With MockAudio installed
    installMockAudio();
    const callbacks = {
      onStateChange: jest.fn(),
      onEnded: jest.fn(),
      onTimeUpdate: jest.fn(),
      onError: jest.fn(),
    };
    const engine = new HtmlAudioEngine(callbacks);
    const primary = MockAudio.instances[0];

    expect(engine.currentTime).toBe(0);
    expect(engine.duration).toBe(0);

    // Load without and with autoplay
    engine.load("https://example.com/1.mp3", false);
    expect(primary.src).toBe("https://example.com/1.mp3");
    expect(primary.load).toHaveBeenCalledTimes(1);
    expect(primary.play).not.toHaveBeenCalled();

    engine.setVolume(2);
    engine.setPlaybackSpeed(0.01);
    engine.load("https://example.com/2.mp3", true);
    expect(primary.volume).toBe(1);
    expect(primary.playbackRate).toBe(0.1);
    expect(primary.play).toHaveBeenCalledTimes(1);

    // DOM event callbacks
    primary.duration = 120;
    primary.buffered = { length: 1, start: () => 0, end: () => 45 };
    primary.dispatch("playing");
    primary.dispatch("waiting");
    primary.dispatch("canplay");
    primary.ended = false;
    primary.dispatch("pause");
    primary.ended = true;
    primary.dispatch("pause"); // ignored when ended
    primary.dispatch("ended");
    expect(callbacks.onStateChange).toHaveBeenCalledWith("playing");
    expect(callbacks.onStateChange).toHaveBeenCalledWith("buffering");
    expect(callbacks.onStateChange).toHaveBeenCalledWith("ready");
    expect(callbacks.onStateChange).toHaveBeenCalledWith("paused");
    expect(callbacks.onStateChange).toHaveBeenCalledWith("ended");
    expect(callbacks.onEnded).toHaveBeenCalledTimes(1);

    // Timeupdate with buffered, empty buffered, and non-finite buffered
    primary.currentTime = 12;
    primary.dispatch("timeupdate");
    expect(callbacks.onTimeUpdate).toHaveBeenLastCalledWith(12, 120, 45);
    primary.buffered = { length: 0, start: () => 0, end: () => 0 };
    primary.dispatch("timeupdate");
    expect(callbacks.onTimeUpdate).toHaveBeenLastCalledWith(12, 120, 12);
    primary.buffered = { length: 1, start: () => 0, end: () => NaN };
    primary.dispatch("timeupdate");
    expect(callbacks.onTimeUpdate).toHaveBeenLastCalledWith(12, 120, 12);

    // Media errors
    primary.error = null;
    primary.dispatch("error");
    expect(callbacks.onError).toHaveBeenLastCalledWith("unknown", "Playback error", undefined);
    primary.error = { code: 2, message: "net" } as MediaError;
    primary.dispatch("error");
    expect(callbacks.onError).toHaveBeenLastCalledWith(
      "network",
      "Audio playback error code 2: net",
      2,
    );
    primary.error = { code: 3, message: "" } as MediaError;
    primary.dispatch("error");
    expect(callbacks.onError).toHaveBeenLastCalledWith(
      "decoding",
      "Audio playback error code 3: unknown",
      3,
    );

    // Play rejections: AbortError ignored, Error & non-Error reported, undefined return safe
    MockAudio.nextPlayResult = () =>
      typeof DOMException !== "undefined"
        ? Promise.reject(new DOMException("aborted", "AbortError"))
        : new Promise<void>((_, reject) => {
            const abortErr = new Error("aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
    engine.play();
    await flushPromises();
    expect(callbacks.onError).toHaveBeenCalledTimes(3);

    MockAudio.nextPlayResult = () => Promise.reject(new Error("blocked"));
    engine.play();
    await flushPromises();
    expect(callbacks.onError).toHaveBeenLastCalledWith("unknown", "Play failure: blocked");

    MockAudio.nextPlayResult = () =>
      new Promise<void>((_, reject) => {
        // oxlint-disable-next-line prefer-promise-reject-errors
        reject("raw failure");
      });
    engine.play();
    await flushPromises();
    expect(callbacks.onError).toHaveBeenLastCalledWith("unknown", "Play failure: raw failure");

    MockAudio.nextPlayResult = () => undefined;
    engine.play();
    MockAudio.nextPlayResult = null;

    // Seek clamping and caught exception
    engine.seekTo(-5);
    expect(primary.currentTime).toBe(0);
    primary.throwOnCurrentTime = true;
    expect(() => engine.seekTo(50)).not.toThrow();
    primary.throwOnCurrentTime = false;

    // Pause and stop
    engine.pause();
    engine.stop();
    expect(callbacks.onStateChange).toHaveBeenLastCalledWith("idle");

    // Preload dedup, replace, and promote
    engine.preload("https://example.com/pre1.mp3");
    expect(MockAudio.instances).toHaveLength(2);
    engine.preload("https://example.com/pre1.mp3"); // dedup
    expect(MockAudio.instances).toHaveLength(2);
    engine.preload("https://example.com/pre2.mp3"); // replaces pre1
    expect(MockAudio.instances).toHaveLength(3);
    const pre2 = MockAudio.instances[2];
    expect(MockAudio.instances[1].src).toBe("");

    engine.load("https://example.com/pre2.mp3", true);
    expect(primary.src).toBe("");
    expect(primary.listenerCount("playing")).toBe(0);
    expect(pre2.listenerCount("playing")).toBe(1);
    expect(pre2.play).toHaveBeenCalledTimes(1);

    // Destroy cleans up preload and primary audio
    engine.preload("https://example.com/pre3.mp3");
    engine.destroy();
    expect(pre2.src).toBe("");
    expect(MockAudio.instances[3].src).toBe("");
  });

  test("WebTrackPlayer covers playback, navigation, repeat modes, queue mutations, ICY, and errors", async () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const audio = MockAudio.instances[0];

    const states: { state: PlaybackState; error?: string }[] = [];
    const playingEvents: boolean[] = [];
    const transitions: { track: number; reason: string }[] = [];
    const progressEvents: { position: number; duration: number; bufferedPosition: number }[] = [];
    const errors: { code: string; message: string; trackIndex?: number }[] = [];
    const metadataEvents: unknown[] = [];
    const icyEvents: unknown[] = [];
    const endedEvents: unknown[] = [];
    const repeatEvents: RepeatMode[] = [];
    const shuffleEvents: { isShuffleEnabled: boolean; playbackOrder: number[] }[] = [];
    let lastAutoplayReq: { requestId: string; currentIndex: number } | null = null;

    player.addListener(INTERNAL_STATE_CHANGED, (e) =>
      states.push(e as { state: PlaybackState; error?: string }),
    );
    player.addListener(INTERNAL_IS_PLAYING_CHANGED, (e) =>
      playingEvents.push((e as { isPlaying: boolean }).isPlaying),
    );
    player.addListener(INTERNAL_TRACK_CHANGED, (e) =>
      transitions.push(e as { track: number; reason: string }),
    );
    player.addListener(INTERNAL_PROGRESS_UPDATE, (e) =>
      progressEvents.push(e as { position: number; duration: number; bufferedPosition: number }),
    );
    player.addListener(INTERNAL_PLAYBACK_ERROR, (e) =>
      errors.push(e as { code: string; message: string; trackIndex?: number }),
    );
    player.addListener(INTERNAL_METADATA_CHANGED, (e) => metadataEvents.push(e));
    player.addListener(INTERNAL_ICY_METADATA_RECEIVED, (e) => icyEvents.push(e));
    player.addListener(INTERNAL_PLAYBACK_ENDED, (e) => endedEvents.push(e));
    player.addListener(INTERNAL_REPEAT_MODE_CHANGED, (e) =>
      repeatEvents.push((e as { repeatMode: RepeatMode }).repeatMode),
    );
    player.addListener(INTERNAL_SHUFFLE_MODE_CHANGED, (e) =>
      shuffleEvents.push(e as { isShuffleEnabled: boolean; playbackOrder: number[] }),
    );
    player.addListener(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (e) => {
      lastAutoplayReq = e as { requestId: string; currentIndex: number };
    });

    await player.setup({ updateMetadataFromIcy: true });
    expect(playingEvents).toEqual([]);

    // Empty queue guards
    player.next();
    player.previous();
    player.updateMetadata({ title: "No Track" });
    player.setSleepTimer(0);
    player.setSleepTimer(-5);
    player.setBrowseTree([]);
    player.setRemoteControls({ capabilities: [RemoteCommand.PlayPause] });
    player.addTracks([]);
    player.insertTracks(0, []);
    player.removeTracks(0, 0);
    player.skipTo(-1);
    player.skipTo(99);
    expect(metadataEvents).toEqual([]);

    // Unstarted queue: play() picks playbackOrder[0]
    player.addTrack({ id: "t1", uri: "https://example.com/t1.mp3", title: "T1" });
    player.addTrack({ id: "t2", uri: "https://example.com/t2.mp3", title: "T2" });
    player.play(); // resumes currentIndex 0
    expect(audio.play).toHaveBeenCalled();

    // Engine state transitions & timeupdate
    audio.dispatch("waiting");
    audio.dispatch("canplay");
    audio.dispatch("playing");
    expect(playingEvents[playingEvents.length - 1]).toBe(true);
    audio.duration = 120;
    audio.buffered = { length: 1, start: () => 0, end: () => 45 };
    audio.currentTime = 2;
    audio.dispatch("timeupdate");
    expect(progressEvents[progressEvents.length - 1]).toEqual({
      position: 2,
      duration: 120,
      bufferedPosition: 45,
    });

    // pause with queue present -> Ready
    audio.ended = false;
    audio.dispatch("pause");
    expect(playingEvents[playingEvents.length - 1]).toBe(false);
    expect(states[states.length - 1].state).toBe(PlaybackState.Ready);

    // previous() at index 0 with RepeatMode.None seeks to 0 regardless of position
    audio.currentTime = 10;
    player.previous();
    expect(audio.currentTime).toBe(0);

    // previous() on later track skips to previous even past 3s
    player.skipTo(1);
    audio.currentTime = 10;
    player.previous();
    expect(transitions[transitions.length - 1]).toEqual({ track: 0, reason: "skipped-previous" });

    // RepeatMode.Queue wraps previous/next
    player.setRepeatMode(RepeatMode.Queue);
    player.previous();
    expect(transitions[transitions.length - 1]).toEqual({ track: 1, reason: "skipped-previous" });
    player.next();
    expect(transitions[transitions.length - 1]).toEqual({ track: 0, reason: "skipped-next" });

    // TrackPlayer helper to grab whichever MockAudio currently has listeners attached
    const currentAudio = () =>
      MockAudio.instances.find((inst) => inst.listenerCount("ended") > 0) ?? audio;

    // RepeatMode.Track repeats on ended
    player.setRepeatMode(RepeatMode.Track);
    currentAudio().dispatch("ended");
    expect(transitions[transitions.length - 1]).toEqual({ track: 0, reason: "repeated" });

    // RepeatMode.None advances on ended then emits PlaybackEnded
    player.setRepeatMode("invalid" as never);
    expect(repeatEvents[repeatEvents.length - 1]).toBe(RepeatMode.None);
    currentAudio().dispatch("ended");
    expect(transitions[transitions.length - 1]).toEqual({ track: 1, reason: "completed" });
    currentAudio().dispatch("ended");
    expect(endedEvents).toHaveLength(1);

    // RepeatMode.Autoplay promotes on ended when preloading
    player.setRepeatMode(RepeatMode.Autoplay);
    expect(lastAutoplayReq).not.toBeNull();
    player.setAutoplayTrack(lastAutoplayReq!.requestId, {
      id: "auto1",
      uri: "https://example.com/auto1.mp3",
    });
    currentAudio().dispatch("ended");
    expect(transitions[transitions.length - 1]).toEqual({ track: 2, reason: "autoplay" });

    // Switch away from Autoplay cancels pending request
    player.setRepeatMode(RepeatMode.None);

    // Shuffle, reshuffle, replaceTrack, moveTrack no-op, updateMetadata
    player.setShuffleMode(true);
    player.reshuffle([2, 0, 1]);
    expect(shuffleEvents.length).toBeGreaterThanOrEqual(2);
    player.replaceTrack(0, { id: "t1r", uri: "https://example.com/t1r.mp3", title: "T1R" });
    player.moveTrack(0, 0); // no-op
    player.updateMetadata({ title: "Updated Title" });
    expect(metadataEvents).toHaveLength(1);

    // Remove current track when others remain emits reason "removed"
    player.skipTo(0);
    player.removeTrack(0);
    expect(transitions[transitions.length - 1].reason).toBe("removed");

    // Live track starts ICY extractor and merges metadata
    const rawMeta = "StreamTitle='DJ - Live Set';";
    const paddedLen = Math.ceil(rawMeta.length / 16) * 16;
    const frame = new Uint8Array(4 + 1 + paddedLen);
    frame[4] = paddedLen / 16;
    frame.set(new TextEncoder().encode(rawMeta), 5);
    globalThis.fetch = jest
      .fn()
      .mockResolvedValue(makeStreamResponse("4", [frame])) as unknown as typeof fetch;

    player.setQueue([
      { id: "live", uri: "https://example.com/live.mp3", isLive: true, title: "Radio" },
    ]);
    player.skipTo(0);
    await flushPromises();
    expect(icyEvents).toHaveLength(1);
    expect(metadataEvents).toHaveLength(2);

    // Playback error event
    const activeAudio = currentAudio();
    activeAudio.error = { code: 2, message: "dropped" } as MediaError;
    activeAudio.dispatch("error");
    expect(errors).toHaveLength(1);
    expect(states[states.length - 1].state).toBe(PlaybackState.Error);

    // Removing all tracks stops engine & clears queue; clearQueue resets
    player.removeTracks(0, 1);
    player.setQueue([{ id: "last", uri: "https://example.com/last.mp3" }]);
    player.clearQueue();
    player.setQueue([]);
    // Empty queue pause emits Idle
    const endAudio = currentAudio();
    endAudio.ended = false;
    endAudio.dispatch("pause");
    expect(states[states.length - 1].state).toBe(PlaybackState.Idle);
    expect(playingEvents).toContain(true);
    expect(playingEvents).toContain(false);
  });

  test("WebIcyMetadataExtractor handles streaming, dedup, invalid headers, !ok, errors, and mid-stream abort", async () => {
    const received: unknown[] = [];
    const extractor = new WebIcyMetadataExtractor((m) => received.push(m));

    // Empty URL no-op
    extractor.start("");

    // Missing icy-metaint header
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockResolvedValueOnce(makeStreamResponse(null, []));
    extractor.start("https://example.com/no-header");
    await flushPromises();
    expect(fetchMock).toHaveBeenLastCalledWith("https://example.com/no-header", {
      headers: { "Icy-MetaData": "1" },
      signal: expect.any(AbortSignal),
    });
    expect(received).toHaveLength(0);

    // !response.ok and null body are ignored cleanly
    fetchMock.mockResolvedValueOnce(makeStreamResponse("4", [], { ok: false }));
    extractor.start("https://example.com/http-500");
    await flushPromises();
    expect(received).toHaveLength(0);

    fetchMock.mockResolvedValueOnce(makeStreamResponse("4", [], { hasBody: false }));
    extractor.start("https://example.com/no-body");
    await flushPromises();
    expect(received).toHaveLength(0);

    // Invalid icy-metaint header
    fetchMock.mockResolvedValueOnce(makeStreamResponse("0", []));
    extractor.start("https://example.com/bad-header");
    await flushPromises();
    expect(received).toHaveLength(0);

    // Valid stream with duplicate metadata frame + undefined chunk
    const rawMeta = "StreamTitle='Band - Track';";
    const paddedLen = Math.ceil(rawMeta.length / 16) * 16;
    const frame = new Uint8Array(4 + 1 + paddedLen);
    frame[4] = paddedLen / 16;
    frame.set(new TextEncoder().encode(rawMeta), 5);
    const resp = makeStreamResponse("4", [undefined, frame, frame]);
    fetchMock.mockResolvedValueOnce(resp);
    extractor.start("https://example.com/stream");
    await flushPromises();
    expect(received).toEqual([
      { artist: "Band", title: "Track", raw: "StreamTitle='Band - Track';" },
    ]);
    expect(resp._reader.cancel).toHaveBeenCalledTimes(1);

    // Stop resets lastSignature so next identical frame emits again
    extractor.stop();
    fetchMock.mockResolvedValueOnce(makeStreamResponse("4", [frame]));
    extractor.start("https://example.com/stream");
    await flushPromises();
    expect(received).toHaveLength(2);
    expect(received[1]).toEqual(received[0]);

    // Mid-stream abort triggers AbortController signal while fetch is still pending
    let capturedSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce((_url: string, init: { signal?: AbortSignal }) => {
      capturedSignal = init?.signal;
      return new Promise(() => {});
    });
    extractor.start("https://example.com/hanging");
    expect(capturedSignal?.aborted).toBe(false);
    extractor.stop();
    expect(capturedSignal?.aborted).toBe(true);

    // Fetch rejection is swallowed cleanly without emitting metadata
    const countBeforeReject = received.length;
    fetchMock.mockRejectedValueOnce(new Error("CORS blocked"));
    extractor.start("https://example.com/cors");
    await flushPromises();
    expect(received).toHaveLength(countBeforeReject);
    extractor.stop();
  });

  test("MediaSessionController handles null session, null metadata, fallbacks, and Stop handler", () => {
    const actions = {
      play: jest.fn(),
      pause: jest.fn(),
      stop: jest.fn(),
      next: jest.fn(),
      previous: jest.fn(),
      seekTo: jest.fn(),
      seekRelative: jest.fn(),
      emit: jest.fn(),
    };

    // Null session: all methods safely no-op
    const nullController = new MediaSessionController(actions, null);
    nullController.setCommands({ capabilities: [RemoteCommand.PlayPause] });
    nullController.updateMetadata({ id: "1", uri: "a.mp3" });
    nullController.updatePlaybackState("playing");
    nullController.updatePositionState({ duration: 100, position: 10, playbackRate: 1 });
    nullController.reassertOnce();
    nullController.destroy();

    // Active session with MediaMetadata undefined, Stop handler enabled, and throwing setPositionState
    delete (globalThis as { MediaMetadata?: unknown }).MediaMetadata;
    const handlers = new Map<string, ((d: MediaSessionActionDetails) => void) | null>();
    const session = {
      metadata: null as unknown,
      playbackState: "none",
      setActionHandler: jest.fn(
        (action: string, handler: ((d: MediaSessionActionDetails) => void) | null) => {
          handlers.set(action, handler);
        },
      ),
      setPositionState: jest.fn(() => {
        throw new Error("out of range");
      }),
    };

    const controller = new MediaSessionController(actions, session);
    controller.setCommands({}); // undefined capabilities
    controller.setCommands({
      capabilities: [
        RemoteCommand.Stop,
        RemoteCommand.Seek,
        RemoteCommand.JumpForward,
        RemoteCommand.JumpBackward,
      ],
    });
    handlers.get("stop")?.({} as MediaSessionActionDetails);
    handlers.get("seekto")?.({ seekTime: -10 } as MediaSessionActionDetails);
    handlers.get("seekforward")?.({ seekOffset: 25 } as MediaSessionActionDetails);
    handlers.get("seekbackward")?.({ seekOffset: 15 } as MediaSessionActionDetails);

    expect(actions.emit).toHaveBeenCalledWith(INTERNAL_REMOTE_STOP);
    expect(actions.stop).toHaveBeenCalledTimes(1);
    expect(actions.emit).toHaveBeenCalledWith(INTERNAL_REMOTE_SEEK, { position: 0 });
    expect(actions.emit).toHaveBeenCalledWith(INTERNAL_REMOTE_FORWARD, { interval: 25 });
    expect(actions.emit).toHaveBeenCalledWith(INTERNAL_REMOTE_BACKWARD, { interval: 15 });

    // Artwork string vs omitted, and null metadata
    controller.updateMetadata({ id: "1", uri: "a.mp3", artwork: "https://example.com/art.png" });
    expect(session.metadata).toEqual({
      title: "",
      artist: "",
      album: "",
      artwork: [{ src: "https://example.com/art.png" }],
    });
    controller.updateMetadata({ id: "2", uri: "b.mp3", title: "No Art" });
    expect(session.metadata).toEqual({
      title: "No Art",
      artist: "",
      album: "",
      artwork: [],
    });
    controller.updateMetadata(null);
    expect(session.metadata).toBeNull();

    // Throwing setPositionState is swallowed
    expect(() =>
      controller.updatePositionState({ duration: 100, position: 10, playbackRate: 0 }),
    ).not.toThrow();
  });

  test("WebTrackPlayer TrackSourceRequested handles listener gating, missing, expired, error retry, and stale cancel", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const activeAudio = () =>
      MockAudio.instances.find((inst) => inst.listenerCount("playing") > 0) ??
      MockAudio.instances[0];
    const sourceRequests: { requestId: string; index: number; reason: string }[] = [];
    const errors: { code: string; message: string }[] = [];
    const queueEvents: { tracks: { id: string; uri: string; expiresAt?: number }[] }[] = [];

    player.addListener(INTERNAL_TRACK_SOURCE_REQUESTED, (e) =>
      sourceRequests.push(e as { requestId: string; index: number; reason: string }),
    );
    player.addListener(INTERNAL_PLAYBACK_ERROR, (e) =>
      errors.push(e as { code: string; message: string }),
    );
    player.addListener(INTERNAL_QUEUE_CHANGED, (e) =>
      queueEvents.push(e as { tracks: { id: string; uri: string; expiresAt?: number }[] }),
    );

    // Without listener enabled, missing URI never emits TrackSourceRequested and errors fail immediately
    player.setQueue([{ id: "bad", uri: "https://example.com/bad.mp3" }]);
    player.skipTo(0);
    activeAudio().error = { code: 2, message: "403" } as MediaError;
    activeAudio().dispatch("error");
    expect(sourceRequests).toHaveLength(0);
    expect(errors).toHaveLength(1);

    // Enable listener: missing URI triggers proactive request; resolve updates queue & loads audio
    errors.length = 0;
    player.setTrackSourceListenerEnabled(true);
    player.setQueue([{ id: "lazy", uri: "" }]);
    player.play();
    expect(sourceRequests).toHaveLength(1);
    expect(sourceRequests[0]).toMatchObject({ index: 0, reason: "missing" });
    player.resolveTrackSource(sourceRequests[0].requestId, {
      uri: "https://example.com/lazy-fresh.mp3",
      expiresAt: Date.now() - 1000,
    });
    expect(activeAudio().src).toBe("https://example.com/lazy-fresh.mp3");
    expect(queueEvents[queueEvents.length - 1].tracks[0].uri).toBe(
      "https://example.com/lazy-fresh.mp3",
    );

    // Skipping to an expired track triggers reason "expired"; resolving without expiresAt clears it
    player.setQueue([
      { id: "ok", uri: "https://example.com/ok.mp3" },
      { id: "exp", uri: "https://example.com/exp.mp3", expiresAt: Date.now() + 2000 },
    ]);
    player.skipTo(1);
    expect(sourceRequests).toHaveLength(2);
    expect(sourceRequests[1]).toMatchObject({ index: 1, reason: "expired" });
    player.resolveTrackSource(sourceRequests[1].requestId, {
      uri: "https://example.com/exp-fresh.mp3",
    });
    expect(activeAudio().src).toBe("https://example.com/exp-fresh.mp3");
    expect(queueEvents[queueEvents.length - 1].tracks[1].expiresAt).toBeUndefined();

    // Reactive error retry preserves position & resumes, max 1 retry per load
    activeAudio().dispatch("playing");
    activeAudio().dispatch("loadedmetadata");
    activeAudio().currentTime = 42;
    activeAudio().error = { code: 2, message: "HTTP 403" } as MediaError;
    activeAudio().dispatch("error");
    expect(sourceRequests).toHaveLength(3);
    expect(sourceRequests[2]).toMatchObject({ index: 1, reason: "error" });
    expect(errors).toHaveLength(0);

    activeAudio().play.mockClear();
    player.resolveTrackSource(sourceRequests[2].requestId, {
      uri: "https://example.com/exp-retry.mp3",
    });
    expect(activeAudio().src).toBe("https://example.com/exp-retry.mp3");
    // Real readyState=0 defers seek until loadedmetadata arrives
    expect(activeAudio().currentTime).toBe(0);
    activeAudio().dispatch("loadedmetadata");
    expect(activeAudio().currentTime).toBe(42);
    expect(activeAudio().play).toHaveBeenCalledTimes(1);

    // Second error on same load fails immediately (no infinite loop)
    activeAudio().error = { code: 2, message: "HTTP 403 again" } as MediaError;
    activeAudio().dispatch("error");
    expect(sourceRequests).toHaveLength(3);
    expect(errors).toHaveLength(1);

    // stop() cancels pending request and ignores late resolve
    player.setQueue([{ id: "cancel-me", uri: "" }]);
    player.play();
    expect(sourceRequests).toHaveLength(4);
    player.stop();
    player.resolveTrackSource(sourceRequests[3].requestId, {
      uri: "https://example.com/late.mp3",
    });
    expect(activeAudio().src).toBe("");
    expect(errors).toHaveLength(1);
  });

  test("WebTrackPlayer TrackSourceRequested covers code 4 retry, non-retryable errors, paused preserve, resolve(null), queue cancel, and timeout", () => {
    jest.useFakeTimers();
    try {
      installMockAudio();
      const player = new WebTrackPlayer();
      const activeAudio = () =>
        MockAudio.instances.find((inst) => inst.listenerCount("playing") > 0) ??
        MockAudio.instances[0];
      const sourceRequests: { requestId: string; index: number; reason: string }[] = [];
      const errors: { code: string; message: string }[] = [];
      const states: { state: PlaybackState }[] = [];
      const queueEvents: {
        tracks: { id: string; uri: string; headers?: Record<string, string>; mimeType?: string }[];
      }[] = [];

      player.addListener(INTERNAL_TRACK_SOURCE_REQUESTED, (e) =>
        sourceRequests.push(e as { requestId: string; index: number; reason: string }),
      );
      player.addListener(INTERNAL_PLAYBACK_ERROR, (e) =>
        errors.push(e as { code: string; message: string }),
      );
      player.addListener(INTERNAL_STATE_CHANGED, (e) => states.push(e as { state: PlaybackState }));
      player.addListener(INTERNAL_QUEUE_CHANGED, (e) =>
        queueEvents.push(
          e as {
            tracks: {
              id: string;
              uri: string;
              headers?: Record<string, string>;
              mimeType?: string;
            }[];
          },
        ),
      );

      player.setTrackSourceListenerEnabled(true);

      // Non-retryable decode error (code 3) fails immediately without requesting source
      player.setQueue([{ id: "decode", uri: "https://example.com/corrupt.mp3" }]);
      player.skipTo(0);
      activeAudio().error = { code: 3, message: "decode failed" } as MediaError;
      activeAudio().dispatch("error");
      expect(sourceRequests).toHaveLength(0);
      expect(errors).toHaveLength(1);
      expect(states[states.length - 1].state).toBe(PlaybackState.Error);

      // MEDIA_ERR_SRC_NOT_SUPPORTED (code 4) triggers retry and preserves paused state + merges headers/mimeType
      player.setQueue([{ id: "src4", uri: "https://example.com/old.mp3" }]);
      player.skipTo(0);
      const audioBeforeRetry = activeAudio();
      const playSpy = jest.spyOn(audioBeforeRetry, "play");
      audioBeforeRetry.error = { code: 4, message: "not supported" } as MediaError;
      audioBeforeRetry.dispatch("error");
      expect(sourceRequests).toHaveLength(1);
      expect(sourceRequests[0]).toMatchObject({ index: 0, reason: "error" });
      playSpy.mockClear();

      player.resolveTrackSource(sourceRequests[0].requestId, {
        uri: "https://example.com/new.mp3",
        headers: { Authorization: "Bearer xyz" },
        mimeType: "audio/mpeg",
      });
      expect(playSpy).not.toHaveBeenCalled();
      expect(queueEvents[queueEvents.length - 1].tracks[0]).toMatchObject({
        uri: "https://example.com/new.mp3",
        headers: { Authorization: "Bearer xyz" },
        mimeType: "audio/mpeg",
      });

      // resolve(null) on missing URI emits PlaybackError and Error state
      player.setQueue([{ id: "null-res", uri: "" }]);
      player.play();
      expect(sourceRequests).toHaveLength(2);
      player.resolveTrackSource(sourceRequests[1].requestId, null);
      expect(errors).toHaveLength(2);
      expect(states[states.length - 1].state).toBe(PlaybackState.Error);

      // clearQueue() cancels pending request and ignores late resolve
      player.setQueue([{ id: "clear-me", uri: "" }]);
      player.play();
      expect(sourceRequests).toHaveLength(3);
      player.clearQueue();
      player.resolveTrackSource(sourceRequests[2].requestId, {
        uri: "https://example.com/late.mp3",
      });
      expect(errors).toHaveLength(2);

      // Safety timeout emits PlaybackError and transitions to Error state
      player.setQueue([{ id: "timeout-me", uri: "" }]);
      player.play();
      expect(sourceRequests).toHaveLength(4);
      jest.advanceTimersByTime(10_000);
      expect(errors).toHaveLength(3);
      expect(states[states.length - 1].state).toBe(PlaybackState.Error);

      // Disabling listener stops future requests
      player.setTrackSourceListenerEnabled(false);
      player.setQueue([{ id: "no-listener", uri: "" }]);
      player.play();
      expect(sourceRequests).toHaveLength(4);
    } finally {
      jest.useRealTimers();
    }
  });

  test("WebTrackPlayer setQueue supports startIndex, startPlaying, and lazy TrackSourceRequested", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const activeAudio = () =>
      MockAudio.instances.find((inst) => inst.listenerCount("playing") > 0) ??
      MockAudio.instances[0];
    const transitions: { track: number; reason: string }[] = [];
    const sourceRequests: { requestId: string; index: number; reason: string }[] = [];
    const states: { state: PlaybackState }[] = [];

    player.addListener(INTERNAL_TRACK_CHANGED, (e) =>
      transitions.push(e as { track: number; reason: string }),
    );
    player.addListener(INTERNAL_TRACK_SOURCE_REQUESTED, (e) =>
      sourceRequests.push(e as { requestId: string; index: number; reason: string }),
    );
    player.addListener(INTERNAL_STATE_CHANGED, (e) => states.push(e as { state: PlaybackState }));

    // startIndex + startPlaying: true loads and plays target directly without loading index 0
    const playSpy = jest.spyOn(activeAudio(), "play");
    player.setQueue(
      [
        { id: "t0", uri: "https://example.com/0.mp3" },
        { id: "t1", uri: "https://example.com/1.mp3" },
        { id: "t2", uri: "https://example.com/2.mp3" },
      ],
      { startIndex: 1, startPlaying: true },
    );
    expect(activeAudio().src).toBe("https://example.com/1.mp3");
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(transitions[transitions.length - 1]).toEqual({ track: 1, reason: "skipped-to" });

    // startPlaying: false loads target paused even if previously playing
    activeAudio().dispatch("playing");
    playSpy.mockClear();
    player.setQueue(
      [
        { id: "a", uri: "https://example.com/a.mp3" },
        { id: "b", uri: "https://example.com/b.mp3" },
      ],
      { startIndex: 1, startPlaying: false },
    );
    expect(activeAudio().src).toBe("https://example.com/b.mp3");
    expect(playSpy).not.toHaveBeenCalled();

    // Empty queue ignores options and transitions to Idle
    player.setQueue([], { startIndex: 5, startPlaying: true });
    expect(states[states.length - 1].state).toBe(PlaybackState.Idle);

    // Lazy startIndex triggers TrackSourceRequested and plays after resolve when startPlaying: true
    player.setTrackSourceListenerEnabled(true);
    playSpy.mockClear();
    player.setQueue(
      [
        { id: "ok", uri: "https://example.com/ok.mp3" },
        { id: "lazy", uri: "" },
      ],
      { startIndex: 1, startPlaying: true },
    );
    expect(sourceRequests).toHaveLength(1);
    expect(sourceRequests[0]).toMatchObject({ index: 1, reason: "missing" });
    player.resolveTrackSource(sourceRequests[0].requestId, {
      uri: "https://example.com/lazy-resolved.mp3",
    });
    expect(activeAudio().src).toBe("https://example.com/lazy-resolved.mp3");
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  test("WebTrackPlayer preserves playWhenReady on skipTo/next/previous and ignores transient pause during autoplay load", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const activeAudio = () =>
      MockAudio.instances.find((inst) => inst.listenerCount("playing") > 0) ??
      MockAudio.instances[0];
    const totalPlayCalls = () =>
      MockAudio.instances.reduce((sum, inst) => sum + inst.play.mock.calls.length, 0);
    const clearPlayCalls = () => MockAudio.instances.forEach((inst) => inst.play.mockClear());

    player.setQueue([
      { id: "t0", uri: "https://example.com/0.mp3" },
      { id: "t1", uri: "https://example.com/1.mp3" },
      { id: "t2", uri: "https://example.com/2.mp3" },
    ]);

    // Paused skipTo / next / previous must NOT call play()
    player.skipTo(1);
    expect(activeAudio().src).toBe("https://example.com/1.mp3");
    expect(totalPlayCalls()).toBe(0);

    player.next();
    expect(activeAudio().src).toBe("https://example.com/2.mp3");
    expect(totalPlayCalls()).toBe(0);

    player.previous();
    expect(activeAudio().src).toBe("https://example.com/1.mp3");
    expect(totalPlayCalls()).toBe(0);

    // Playing (including buffering after play()) preserves autoplay across skipTo / next
    player.play();
    expect(totalPlayCalls()).toBe(1);
    clearPlayCalls();

    // Simulate transient queued pause emitted by <audio>.load() during an autoplay switch
    player.skipTo(2);
    expect(totalPlayCalls()).toBe(1);
    activeAudio().ended = false;
    activeAudio().dispatch("pause");

    // Subsequent skipTo must STILL autoplay because transient pause did not clobber playWhenReady
    clearPlayCalls();
    player.skipTo(0);
    expect(totalPlayCalls()).toBe(1);

    // Once playing starts, an external pause DOES clear playWhenReady
    activeAudio().dispatch("playing");
    activeAudio().dispatch("pause");
    clearPlayCalls();
    player.skipTo(1);
    expect(totalPlayCalls()).toBe(0);

    // Cold-start end/repeat still auto-plays when paused previously
    player.setRepeatMode(RepeatMode.Track);
    activeAudio().dispatch("ended");
    expect(totalPlayCalls()).toBe(1);
  });

  test("WebTrackPlayer emits autoplayTrackChanged when preloaded and clears on every invalidation", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const autoplayTracks: ({ id: string; uri: string | number } | null)[] = [];
    let lastReqId = "";

    player.addListener(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (evt) => {
      lastReqId = (evt as { requestId: string }).requestId;
    });
    player.addListener(INTERNAL_AUTOPLAY_TRACK_CHANGED, (evt) => {
      autoplayTracks.push((evt as { track: { id: string; uri: string | number } | null }).track);
    });

    const seedPreload = (recId: string) => {
      player.setAutoplayTrack(lastReqId, { id: recId, uri: `https://example.com/${recId}.mp3` });
    };

    player.setQueue([
      { id: "a", uri: "https://example.com/a.mp3" },
      { id: "b", uri: "https://example.com/b.mp3" },
    ]);
    player.setRepeatMode(RepeatMode.Autoplay);
    player.skipTo(1);

    // Preloading emits track; leaving Autoplay clears
    seedPreload("r1");
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r1");
    player.setRepeatMode(RepeatMode.None);
    expect(autoplayTracks[autoplayTracks.length - 1]).toBeNull();

    // Shuffle toggle clears
    player.setRepeatMode(RepeatMode.Autoplay);
    seedPreload("r2");
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r2");
    player.setShuffleMode(true);
    expect(autoplayTracks[autoplayTracks.length - 1]).toBeNull();

    // Queue mutation clears (addTrack when on last track)
    player.setShuffleMode(false);
    player.skipTo(1);
    seedPreload("r3");
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r3");
    player.addTrack({ id: "c", uri: "https://example.com/c.mp3" });
    expect(autoplayTracks[autoplayTracks.length - 1]).toBeNull();

    // skipTo clears
    player.skipTo(2);
    seedPreload("r4");
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r4");
    player.skipTo(0);
    expect(autoplayTracks[autoplayTracks.length - 1]).toBeNull();

    // previous() clears
    player.skipTo(2);
    seedPreload("r5");
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r5");
    player.previous();
    expect(autoplayTracks[autoplayTracks.length - 1]).toBeNull();

    // stop() preserves queue & autoplay; clearQueue() clears
    player.skipTo(2);
    seedPreload("r6");
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r6");
    player.stop();
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r6");
    player.clearQueue();
    expect(autoplayTracks[autoplayTracks.length - 1]).toBeNull();

    // Promotion on next() clears
    player.setQueue([{ id: "solo", uri: "https://example.com/solo.mp3" }]);
    player.setRepeatMode(RepeatMode.Autoplay);
    seedPreload("r7");
    expect(autoplayTracks[autoplayTracks.length - 1]?.id).toBe("r7");
    player.next();
    expect(autoplayTracks[autoplayTracks.length - 1]).toBeNull();
  });

  test("WebTrackPlayer sleep timer supports duration while paused and afterTracks across repeat modes", () => {
    jest.useFakeTimers();
    try {
      installMockAudio();
      const player = new WebTrackPlayer();
      const activeAudio = () =>
        MockAudio.instances.find((inst) => inst.listenerCount("ended") > 0) ??
        MockAudio.instances[0];
      const states: unknown[] = [];
      const triggered: { mode: string }[] = [];
      const transitions: { track: number; reason: string }[] = [];
      let lastAutoplayReqId = "";

      player.addListener(INTERNAL_SLEEP_TIMER_CHANGED, (evt) =>
        states.push((evt as { timer: unknown }).timer),
      );
      player.addListener(INTERNAL_SLEEP_TIMER_COMPLETE, (evt) =>
        triggered.push(evt as { mode: string }),
      );
      player.addListener(INTERNAL_TRACK_CHANGED, (evt) =>
        transitions.push(evt as { track: number; reason: string }),
      );
      player.addListener(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (evt) => {
        lastAutoplayReqId = (evt as { requestId: string }).requestId;
      });

      player.setQueue([
        { id: "t0", uri: "https://example.com/0.mp3" },
        { id: "t1", uri: "https://example.com/1.mp3" },
      ]);

      // Duration timer keeps counting while paused and emits mode: "duration"
      player.pause();
      player.setSleepTimer(5);
      jest.advanceTimersByTime(5_000);
      expect(triggered).toEqual([{ mode: "duration" }]);
      expect(states[states.length - 1]).toBeNull();

      // afterTracks pauses BEFORE repeating in RepeatMode.Track
      triggered.length = 0;
      transitions.length = 0;
      player.setRepeatMode(RepeatMode.Track);
      player.setSleepTimerTracks(1);
      activeAudio().dispatch("ended");
      expect(triggered).toEqual([{ mode: "tracks" }]);
      expect(transitions).toEqual([]);
      expect(states[states.length - 1]).toBeNull();

      // afterTracks pauses BEFORE wrapping in RepeatMode.Queue; manual skip/next/prev do NOT decrement
      triggered.length = 0;
      transitions.length = 0;
      player.setRepeatMode(RepeatMode.Queue);
      player.setSleepTimerTracks(2);
      player.next();
      player.previous();
      player.skipTo(1);
      expect(states[states.length - 1]).toEqual({ mode: "tracks", remainingTracks: 2 });
      activeAudio().dispatch("ended"); // wraps 1 -> 0, remaining 1
      expect(states[states.length - 1]).toEqual({ mode: "tracks", remainingTracks: 1 });
      transitions.length = 0;
      activeAudio().dispatch("ended"); // stops before 0 -> 1
      expect(triggered).toEqual([{ mode: "tracks" }]);
      expect(transitions).toEqual([]);

      // afterTracks pauses BEFORE promoting autoplay
      triggered.length = 0;
      transitions.length = 0;
      player.setRepeatMode(RepeatMode.Autoplay);
      player.skipTo(1);
      player.setAutoplayTrack(lastAutoplayReqId, {
        id: "auto",
        uri: "https://example.com/auto.mp3",
      });
      transitions.length = 0;
      player.setSleepTimerTracks(1);
      activeAudio().dispatch("ended");
      expect(triggered).toEqual([{ mode: "tracks" }]);
      expect(transitions).toEqual([]);

      // Removing/replacing current track keeps timer armed; emptying queue clears silently
      triggered.length = 0;
      player.setRepeatMode(RepeatMode.None);
      player.setSleepTimerTracks(2);
      player.replaceTrack(1, { id: "t1-new", uri: "https://example.com/1-new.mp3" });
      expect(states[states.length - 1]).toEqual({ mode: "tracks", remainingTracks: 2 });
      player.removeTrack(1);
      expect(states[states.length - 1]).toEqual({ mode: "tracks", remainingTracks: 2 });
      player.removeTrack(0);
      expect(states[states.length - 1]).toBeNull();
      expect(triggered).toEqual([]);

      // setQueue([]) also clears sleep timer silently
      player.setQueue([{ id: "solo", uri: "https://example.com/solo.mp3" }]);
      player.setSleepTimerTracks(1);
      player.setQueue([]);
      expect(states[states.length - 1]).toBeNull();
      expect(triggered).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("HtmlAudioEngine defers seekTo until loadedmetadata when readyState is 0, clears stale pending seek on load, and preserves props on preload promote", () => {
    installMockAudio();
    const engine = new HtmlAudioEngine({
      onStateChange: jest.fn(),
      onEnded: jest.fn(),
      onTimeUpdate: jest.fn(),
      onError: jest.fn(),
    });
    const primary = MockAudio.instances[0];
    primary.readyState = 0;

    // Deferred seek applies once loadedmetadata fires
    engine.load("https://example.com/track-a.mp3", true);
    engine.seekTo(42.5);
    expect(primary.currentTime).toBe(0);
    primary.readyState = 1;
    primary.dispatch("loadedmetadata");
    expect(primary.currentTime).toBe(42.5);

    // Loading a new URI clears any stale pending seek from the previous track
    primary.currentTime = 0;
    primary.readyState = 0;
    engine.seekTo(99);
    engine.load("https://example.com/track-b.mp3", false);
    primary.readyState = 1;
    primary.dispatch("loadedmetadata");
    expect(primary.currentTime).toBe(0);

    // Preload promotion preserves volume, playbackRate, and preservesPitch without calling load()
    engine.setVolume(0.35);
    engine.setPlaybackSpeed(1.5);
    engine.preload("https://example.com/pre.mp3");
    const pre = MockAudio.instances[1];
    pre.load.mockClear();
    engine.load("https://example.com/pre.mp3", false);
    expect(pre.load).not.toHaveBeenCalled();
    expect(pre.volume).toBe(0.35);
    expect(pre.playbackRate).toBe(1.5);
    expect(pre.preservesPitch).toBe(true);
    engine.destroy();
  });

  test("WebTrackPlayer does not fetch ICY metadata when updateMetadataFromIcy is false", async () => {
    installMockAudio();
    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const player = new WebTrackPlayer();
    await player.setup({ updateMetadataFromIcy: false });
    player.setQueue([{ id: "live", uri: "https://example.com/live.mp3", isLive: true }]);
    player.skipTo(0);
    await flushPromises();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("WebTrackPlayer cancels pending TrackSourceRequested when queue mutations shift or invalidate its index", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const requests: { requestId: string; index: number; reason: string }[] = [];
    const queueEvents: { tracks: { id: string; uri: string }[] }[] = [];

    player.addListener(INTERNAL_TRACK_SOURCE_REQUESTED, (e) =>
      requests.push(e as { requestId: string; index: number; reason: string }),
    );
    player.addListener(INTERNAL_QUEUE_CHANGED, (e) =>
      queueEvents.push(e as { tracks: { id: string; uri: string }[] }),
    );
    player.setTrackSourceListenerEnabled(true);

    // removeTrack(0) cancels pending request at 1, shifts t1 to 0, and re-requests at index 0
    player.setQueue([
      { id: "t0", uri: "https://example.com/0.mp3" },
      { id: "t1", uri: "" },
      { id: "t2", uri: "https://example.com/2.mp3" },
    ]);
    player.skipTo(1);
    expect(requests).toHaveLength(1);
    const staleRemoveReq = requests[0].requestId;
    player.removeTrack(0);
    expect(requests).toHaveLength(2);
    expect(requests[1].index).toBe(0);
    const countAfterRemove = queueEvents.length;
    player.resolveTrackSource(staleRemoveReq, { uri: "https://example.com/late-remove.mp3" });
    expect(queueEvents).toHaveLength(countAfterRemove);
    expect(queueEvents[queueEvents.length - 1].tracks[1].uri).toBe("https://example.com/2.mp3");

    // insertTrack(0, ...) cancels stale index 1 request and re-requests at shifted index 2
    player.setQueue([
      { id: "t0", uri: "https://example.com/0.mp3" },
      { id: "t1", uri: "" },
    ]);
    player.skipTo(1);
    const staleInsertReq = requests[requests.length - 1].requestId;
    const countBeforeInsert = requests.length;
    player.insertTrack(0, { id: "new0", uri: "https://example.com/new0.mp3" });
    expect(requests).toHaveLength(countBeforeInsert + 1);
    expect(requests[requests.length - 1].index).toBe(2);
    const countAfterInsert = queueEvents.length;
    player.resolveTrackSource(staleInsertReq, { uri: "https://example.com/late-insert.mp3" });
    expect(queueEvents).toHaveLength(countAfterInsert);

    // moveTrack(0, 1) cancels stale index 1 request and re-requests at moved index 0
    player.setQueue([
      { id: "t0", uri: "https://example.com/0.mp3" },
      { id: "t1", uri: "" },
    ]);
    player.skipTo(1);
    const staleMoveReq = requests[requests.length - 1].requestId;
    const countBeforeMove = requests.length;
    player.moveTrack(0, 1);
    expect(requests).toHaveLength(countBeforeMove + 1);
    expect(requests[requests.length - 1].index).toBe(0);
    const countAfterMove = queueEvents.length;
    player.resolveTrackSource(staleMoveReq, { uri: "https://example.com/late-move.mp3" });
    expect(queueEvents).toHaveLength(countAfterMove);
    player.destroy();
  });

  test("WebTrackPlayer replaces sleep timer modes atomically, keeps timer on stop(), and cancels on clearQueue()", () => {
    jest.useFakeTimers();
    try {
      installMockAudio();
      const player = new WebTrackPlayer();
      const activeAudio = () =>
        MockAudio.instances.find((inst) => inst.listenerCount("ended") > 0) ??
        MockAudio.instances[0];
      const states: unknown[] = [];
      const triggered: { mode: string }[] = [];

      player.addListener(INTERNAL_SLEEP_TIMER_CHANGED, (evt) =>
        states.push((evt as { timer: unknown }).timer),
      );
      player.addListener(INTERNAL_SLEEP_TIMER_COMPLETE, (evt) =>
        triggered.push(evt as { mode: string }),
      );

      player.setQueue([
        { id: "t0", uri: "https://example.com/0.mp3" },
        { id: "t1", uri: "https://example.com/1.mp3" },
      ]);

      // tracks(2) replaced by duration(5)
      player.setSleepTimerTracks(2);
      player.setSleepTimer(5);
      expect((states[states.length - 1] as { mode: string }).mode).toBe("duration");
      activeAudio().dispatch("ended");
      expect(triggered).toEqual([]);
      jest.advanceTimersByTime(5_000);
      expect(triggered).toEqual([{ mode: "duration" }]);

      // duration(5) replaced by tracks(1)
      triggered.length = 0;
      player.setSleepTimer(5);
      player.setSleepTimerTracks(1);
      jest.advanceTimersByTime(5_000);
      expect(triggered).toEqual([]);
      activeAudio().dispatch("ended");
      expect(triggered).toEqual([{ mode: "tracks" }]);

      // stop() keeps active duration timer (still fires); clearQueue() cancels it silently
      triggered.length = 0;
      player.setSleepTimer(5);
      player.stop();
      expect((states[states.length - 1] as { mode: string }).mode).toBe("duration");
      jest.advanceTimersByTime(5_000);
      expect(triggered).toEqual([{ mode: "duration" }]);

      triggered.length = 0;
      player.setSleepTimer(5);
      player.clearQueue();
      jest.advanceTimersByTime(5_000);
      expect(triggered).toEqual([]);
      expect(states[states.length - 1]).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("WebTrackPlayer reshuffle on empty queue does not emit shuffleModeChanged(true)", () => {
    const player = new WebTrackPlayer();
    const shuffleEvents: { isShuffleEnabled: boolean; playbackOrder: number[] }[] = [];
    player.addListener(INTERNAL_SHUFFLE_MODE_CHANGED, (evt) =>
      shuffleEvents.push(evt as { isShuffleEnabled: boolean; playbackOrder: number[] }),
    );
    player.reshuffle([0, 1]);
    expect(shuffleEvents).toEqual([]);
  });

  test("IcyByteDeinterleaver decodes multi-byte UTF-8 split mid-character across chunks", () => {
    const payloads: string[] = [];
    const metaint = 2;
    const rawMeta = "StreamTitle='Beyoncé - Déjà Vu';";
    const encoded = new TextEncoder().encode(rawMeta);
    const paddedLen = Math.ceil(encoded.length / 16) * 16;
    const metaBytes = new Uint8Array(paddedLen);
    metaBytes.set(encoded);

    const frame = new Uint8Array(metaint + 1 + paddedLen);
    frame.set([0x01, 0x02], 0);
    frame[metaint] = paddedLen / 16;
    frame.set(metaBytes, metaint + 1);

    // Push 1 byte at a time so every multi-byte UTF-8 sequence is split across chunks
    const deinterleaver = new IcyByteDeinterleaver(metaint, (raw) => payloads.push(raw));
    for (let i = 0; i < frame.length; i++) {
      deinterleaver.push(frame.slice(i, i + 1));
    }

    expect(payloads).toHaveLength(1);
    const parsed = parseIcyPayload(payloads[0]);
    expect(parsed?.artist).toBe("Beyoncé");
    expect(parsed?.title).toBe("Déjà Vu");
  });

  test("WebTrackPlayer empty-to-nonempty add/insert, non-destructive stop vs clearQueue, preload checks, and final-track sleep timer+ended", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const states: PlaybackState[] = [];
    const ended: number[] = [];
    const sleepTriggered: string[] = [];
    const trackEvents: number[] = [];
    const errorEvents: { code: string; message: string }[] = [];

    player.addListener(INTERNAL_STATE_CHANGED, (e) => states.push(e.state));
    player.addListener(INTERNAL_PLAYBACK_ENDED, (e) => ended.push(e.track));
    player.addListener(INTERNAL_SLEEP_TIMER_COMPLETE, (e) => sleepTriggered.push(e.mode));
    player.addListener(INTERNAL_TRACK_CHANGED, (e) => trackEvents.push(e.track));
    player.addListener(INTERNAL_PLAYBACK_ERROR, (e) => errorEvents.push(e));

    const primary = MockAudio.instances[0];
    // addTracks on empty queue loads track 0 paused and emits TrackChanged(0)
    player.addTracks([{ id: "first", uri: "https://example.com/first.mp3", title: "First" }]);
    expect(trackEvents).toEqual([0]);
    expect(primary.src).toBe("https://example.com/first.mp3");
    expect(primary.play).not.toHaveBeenCalled();
    primary.dispatch("canplay");

    // stop() pauses and seeks to 0 while keeping queue loaded; clearQueue() clears <audio>.src
    player.stop();
    expect(primary.src).toBe("https://example.com/first.mp3");
    expect(states[states.length - 1]).toBe(PlaybackState.Ready);
    player.clearQueue();
    expect(primary.src).toBe("");
    expect(states[states.length - 1]).toBe(PlaybackState.Idle);

    // insertTracks on empty queue loads track 0
    player.insertTracks(0, [{ id: "solo", uri: "https://example.com/solo.mp3" }]);
    expect(primary.src).toBe("https://example.com/solo.mp3");

    // Last track ending under RepeatMode.None with sleepTimer(1) emits BOTH SleepTimerTriggered and PlaybackEnded
    player.play();
    player.setSleepTimerTracks(1);
    MockAudio.instances[MockAudio.instances.length - 1].dispatch("ended");
    expect(sleepTriggered).toEqual(["tracks"]);
    expect(ended).toEqual([0]);
    expect(states[states.length - 1]).toBe(PlaybackState.Ended);

    // HtmlAudioEngine preload promotion checks readyState >= 3 and error immediately
    const engineStates: string[] = [];
    const engineErrors: string[] = [];
    const engine = new HtmlAudioEngine({
      onStateChange: (s) => engineStates.push(s),
      onEnded: jest.fn(),
      onTimeUpdate: jest.fn(),
      onError: (_code, msg) => engineErrors.push(msg),
    });
    engine.preload("https://example.com/ready.mp3");
    const preReady = MockAudio.instances[MockAudio.instances.length - 1];
    preReady.readyState = 4;
    engine.load("https://example.com/ready.mp3", false);
    expect(engineStates[engineStates.length - 1]).toBe("ready");

    engine.preload("https://example.com/broken.mp3");
    const preBroken = MockAudio.instances[MockAudio.instances.length - 1];
    preBroken.error = { code: 2, message: "Preload net err" } as MediaError;
    engine.load("https://example.com/broken.mp3", true);
    expect(engineErrors).toHaveLength(1);
    expect(preBroken.play).not.toHaveBeenCalled();

    // play/pause/seekTo while pending TrackSourceRequested update the active request cleanly
    primary.play.mockClear();
    const sourceRequests: { requestId: string; index: number }[] = [];
    player.addListener(INTERNAL_TRACK_SOURCE_REQUESTED, (e) => sourceRequests.push(e));
    player.setTrackSourceListenerEnabled(true);
    player.setQueue([{ id: "lazy", uri: "" }]);
    expect(sourceRequests).toHaveLength(1);
    expect(states[states.length - 1]).toBe(PlaybackState.Buffering);

    player.play();
    player.seekTo(18);
    player.pause();
    player.resolveTrackSource(sourceRequests[0].requestId, {
      uri: "https://example.com/resolved.mp3",
    });
    expect(primary.currentTime).toBe(0);
    primary.dispatch("loadedmetadata");
    expect(primary.currentTime).toBe(18);
    expect(primary.play).not.toHaveBeenCalled();

    // Missing URI in resolved patch emits PlaybackError instead of silently staying unplayable
    player.setQueue([{ id: "still-missing", uri: "" }]);
    const secondReq = sourceRequests[sourceRequests.length - 1].requestId;
    player.resolveTrackSource(secondReq, { headers: { Authorization: "Bearer x" } });
    expect(errorEvents).toEqual([
      { code: "network", message: "Track source URI is missing", trackIndex: 0 },
    ]);
    expect(states[states.length - 1]).toBe(PlaybackState.Error);

    // Disabling TrackSourceRequested listener cancels pending wait cleanly out of Buffering
    player.setQueue([{ id: "cancelled", uri: "" }]);
    expect(states[states.length - 1]).toBe(PlaybackState.Buffering);
    player.setTrackSourceListenerEnabled(false);
    expect(states[states.length - 1]).toBe(PlaybackState.Ready);

    engine.destroy();
    player.destroy();
  });

  test("HtmlAudioEngine defers NotSupportedError play rejections to the audio error event", async () => {
    installMockAudio();
    const onError = jest.fn();
    const engine = new HtmlAudioEngine({
      onStateChange: jest.fn(),
      onEnded: jest.fn(),
      onTimeUpdate: jest.fn(),
      onError,
    });
    const audio = MockAudio.instances[0];
    MockAudio.nextPlayResult = () =>
      Promise.reject(Object.assign(new Error("bad"), { name: "NotSupportedError" }));

    engine.load("https://example.com/bad.mp3", true);
    await flushPromises();
    expect(onError).not.toHaveBeenCalled();

    audio.error = { code: 4, message: "Failed to open media" } as MediaError;
    audio.dispatch("error");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      "decoding",
      "Audio playback error code 4: Failed to open media",
      4,
    );
    engine.destroy();
  });

  test("MediaSessionController hides seek/jump on live streams, re-syncs on live toggle, and calls seekRelative", () => {
    const actions = {
      play: jest.fn(),
      pause: jest.fn(),
      stop: jest.fn(),
      next: jest.fn(),
      previous: jest.fn(),
      seekTo: jest.fn(),
      seekRelative: jest.fn(),
      emit: jest.fn(),
    };
    const handlers = new Map<string, ((d: MediaSessionActionDetails) => void) | null>();
    const session = {
      metadata: null as unknown,
      playbackState: "none" as MediaSessionPlaybackState,
      setActionHandler: jest.fn(
        (action: string, handler: ((d: MediaSessionActionDetails) => void) | null) => {
          handlers.set(action, handler);
        },
      ),
      setPositionState: jest.fn(),
    };

    const controller = new MediaSessionController(actions, session);
    controller.setCommands({
      capabilities: [RemoteCommand.Seek, RemoteCommand.JumpForward, RemoteCommand.JumpBackward],
      forwardInterval: 15,
      backwardInterval: 5,
    });
    expect(handlers.get("seekto")).toBeTruthy();
    handlers.get("seekforward")?.({} as MediaSessionActionDetails);
    handlers.get("seekbackward")?.({} as MediaSessionActionDetails);
    expect(actions.seekRelative).toHaveBeenNthCalledWith(1, 15);
    expect(actions.seekRelative).toHaveBeenNthCalledWith(2, -5);

    // Switching to live track disables seek/jump handlers automatically and clears position state
    controller.updateMetadata({ id: "live", uri: "https://example.com/live.mp3", isLive: true });
    expect(handlers.get("seekto")).toBeNull();
    expect(handlers.get("seekforward")).toBeNull();
    expect(handlers.get("seekbackward")).toBeNull();
    expect(session.setPositionState).toHaveBeenCalledWith();
    session.setPositionState.mockClear();
    controller.updatePositionState({ duration: 120, position: 10, playbackRate: 1 });
    expect(session.setPositionState).not.toHaveBeenCalled();

    // Switching back from live -> non-live via updateMetadata re-enables seek/jump handlers
    controller.updateMetadata({ id: "vod", uri: "https://example.com/vod.mp3", isLive: false });
    expect(handlers.get("seekto")).toBeTruthy();
    expect(handlers.get("seekforward")).toBeTruthy();
    expect(handlers.get("seekbackward")).toBeTruthy();

    // Clearing live track to null does NOT re-enable seek/jump handlers
    controller.updateMetadata({ id: "live2", uri: "https://example.com/live2.mp3", isLive: true });
    expect(handlers.get("seekto")).toBeNull();
    controller.updateMetadata(null);
    expect(handlers.get("seekto")).toBeNull();

    // Explicit isLiveStream: false overrides track.isLive
    controller.updateMetadata({ id: "live3", uri: "https://example.com/live3.mp3", isLive: true });
    controller.setCommands({
      capabilities: [RemoteCommand.Seek, RemoteCommand.JumpForward, RemoteCommand.JumpBackward],
      forwardInterval: 15,
      backwardInterval: 5,
      isLiveStream: false,
    });
    expect(handlers.get("seekto")).toBeTruthy();
    handlers.get("seekforward")?.({} as MediaSessionActionDetails);
    handlers.get("seekbackward")?.({} as MediaSessionActionDetails);
    expect(actions.emit).toHaveBeenCalledWith(INTERNAL_REMOTE_FORWARD, { interval: 15 });
    expect(actions.emit).toHaveBeenCalledWith(INTERNAL_REMOTE_BACKWARD, { interval: 5 });
  });

  test("WebTrackPlayer covers empty stop, pending stop, pause state preservation, empty URI stop, and sequential metadata merge", () => {
    installMockAudio();
    const player = new WebTrackPlayer();
    const states: PlaybackState[] = [];
    const errors: { code: string; message: string }[] = [];
    const metadataSets: unknown[] = [];

    player.addListener(INTERNAL_STATE_CHANGED, (e) => states.push(e.state));
    player.addListener(INTERNAL_PLAYBACK_ERROR, (e) => errors.push(e));
    player.addListener(INTERNAL_METADATA_CHANGED, (e) => metadataSets.push(e.metadata));

    // stop() on empty queue is a clean Idle no-op (no duplicate Idle transition)
    player.stop();
    expect(states).toEqual([]);

    // stop() while track source request is pending cancels the request, keeps queue, and ignores late valid resolve
    player.setTrackSourceListenerEnabled(true);
    let lastReqId = "";
    player.addListener(INTERNAL_TRACK_SOURCE_REQUESTED, (e) => {
      lastReqId = e.requestId;
    });
    player.setQueue([{ id: "lazy", uri: "" }], { startPlaying: true });
    expect(lastReqId).not.toBe("");
    player.seekTo(30);
    player.stop();
    expect(states[states.length - 1]).toBe(PlaybackState.Ready);
    player.resolveTrackSource(lastReqId, { uri: "https://example.com/late-after-stop.mp3" });
    expect(MockAudio.instances[0].src).toBe("");
    expect(errors).toEqual([]);

    // pause() does not flip Error or Ended back to Ready
    player.setTrackSourceListenerEnabled(false);
    player.setQueue([
      { id: "ok", uri: "https://example.com/ok.mp3", title: "OK", artist: "Artist" },
    ]);
    const audio = MockAudio.instances[0];
    audio.error = { code: 3, message: "decode error" } as MediaError;
    audio.dispatch("error");
    expect(states[states.length - 1]).toBe(PlaybackState.Error);
    const errStateCount = states.length;
    player.pause();
    expect(states.length).toBe(errStateCount);

    audio.error = null;
    audio.dispatch("ended");
    expect(states[states.length - 1]).toBe(PlaybackState.Ended);
    const endedStateCount = states.length;
    player.pause();
    expect(states.length).toBe(endedStateCount);

    // Empty URI with no listener stops engine and clears src instead of leaving old audio playing
    player.setQueue([
      { id: "ok", uri: "https://example.com/ok.mp3", title: "OK", artist: "Artist" },
      { id: "empty", uri: "" },
    ]);
    audio.pause.mockClear();
    player.skipTo(1);
    expect(audio.pause).toHaveBeenCalled();
    expect(audio.src).toBe("");
    expect(states[states.length - 1]).toBe(PlaybackState.Idle);

    // Sequential updateMetadata calls accumulate overrides and emit merged metadata
    player.skipTo(0);
    player.updateMetadata({ title: "Override Title" });
    player.updateMetadata({ artist: "Override Artist" });
    expect(metadataSets).toEqual([
      { title: "Override Title" },
      { title: "Override Title", artist: "Override Artist" },
    ]);
    player.destroy();
  });

  test("covers HtmlAudioEngine preload blank, stale play rejection, and NaN volume/speed guards", async () => {
    installMockAudio();
    const onError = jest.fn();
    const engine = new HtmlAudioEngine({
      onStateChange: jest.fn(),
      onEnded: jest.fn(),
      onTimeUpdate: jest.fn(),
      onError,
    });
    const primary = MockAudio.instances[0];

    // Blank preload URI is a no-op
    engine.preload("   ");
    expect(MockAudio.instances).toHaveLength(1);

    // Non-finite volume / speed are ignored
    engine.setVolume(0.4);
    engine.setVolume(Number.NaN);
    expect(primary.volume).toBe(0.4);
    engine.setPlaybackSpeed(1.5);
    engine.setPlaybackSpeed(Number.NaN);
    expect(primary.playbackRate).toBe(1.5);

    // Stale play() rejection after load() increments loadToken is ignored
    let rejectStale!: (err: unknown) => void;
    MockAudio.nextPlayResult = () =>
      new Promise<void>((_, reject) => {
        rejectStale = reject;
      });
    engine.load("https://example.com/old.mp3", true);
    MockAudio.nextPlayResult = null;
    engine.load("https://example.com/new.mp3", false);
    rejectStale(new Error("stale failure"));
    await flushPromises();
    expect(onError).not.toHaveBeenCalled();

    engine.destroy();
  });

  test("covers WebTrackPlayer guard clauses, mediaSession wiring, replaceTracks pending paths, and preloading skip", () => {
    installMockAudio();
    const origNav = (globalThis as { navigator?: unknown }).navigator;
    const handlers = new Map<string, ((d: MediaSessionActionDetails) => void) | null>();
    const fakeSession = {
      metadata: null as unknown,
      playbackState: "none" as MediaSessionPlaybackState,
      setActionHandler: jest.fn(
        (action: string, handler: ((d: MediaSessionActionDetails) => void) | null) => {
          handlers.set(action, handler);
        },
      ),
      setPositionState: jest.fn(),
    };
    Object.defineProperty(globalThis, "navigator", {
      value: { mediaSession: fakeSession },
      configurable: true,
    });

    const player = new WebTrackPlayer();
    try {
      const activeAudio = () =>
        MockAudio.instances.find((inst) => inst.listenerCount("playing") > 0) ??
        MockAudio.instances[MockAudio.instances.length - 1];

      // Guard clauses on empty queue & non-finite inputs
      player.play();
      expect(activeAudio().play).not.toHaveBeenCalled();
      player.seekTo(Number.NaN);
      player.setVolume(Number.NaN);
      player.setPlaybackSpeed(Number.NaN);
      expect(activeAudio().volume).toBe(1);
      expect(activeAudio().playbackRate).toBe(1);

      // Register all mediaSession handlers and exercise every wired action callback
      player.setRemoteControls({
        capabilities: [
          RemoteCommand.PlayPause,
          RemoteCommand.Stop,
          RemoteCommand.Next,
          RemoteCommand.Previous,
          RemoteCommand.Seek,
          RemoteCommand.JumpForward,
          RemoteCommand.JumpBackward,
          RemoteCommand.Favorite,
        ],
        forwardInterval: 10,
        backwardInterval: 5,
      });

      player.setQueue([
        { id: "a", uri: "https://example.com/a.mp3" },
        { id: "b", uri: "https://example.com/b.mp3" },
      ]);
      activeAudio().dispatch("loadedmetadata");
      handlers.get("play")?.({} as MediaSessionActionDetails);
      handlers.get("pause")?.({} as MediaSessionActionDetails);
      handlers.get("nexttrack")?.({} as MediaSessionActionDetails);
      handlers.get("previoustrack")?.({} as MediaSessionActionDetails);
      activeAudio().dispatch("loadedmetadata");
      handlers.get("seekto")?.({ seekTime: 25 } as MediaSessionActionDetails);
      handlers.get("seekforward")?.({} as MediaSessionActionDetails);
      expect(activeAudio().currentTime).toBe(35);
      handlers.get("seekbackward")?.({} as MediaSessionActionDetails);
      expect(activeAudio().currentTime).toBe(30);
      handlers.get("stop")?.({} as MediaSessionActionDetails);
      expect(activeAudio().currentTime).toBe(0);

      // play() while currentIndex is -1 selects playbackOrder[0]
      (player as unknown as { queueOrder: { currentIndex: number } }).queueOrder.currentIndex = -1;
      player.play();
      expect(activeAudio().play).toHaveBeenCalled();

      // play() when track expires after initial load triggers proactive refresh
      const reqs: { requestId: string; index: number }[] = [];
      player.addListener(INTERNAL_TRACK_SOURCE_REQUESTED, (e) => reqs.push(e));
      player.setTrackSourceListenerEnabled(true);
      const baseNow = 1_000_000;
      const nowSpy = jest.spyOn(Date, "now").mockReturnValue(baseNow);
      try {
        player.setQueue(
          [{ id: "later", uri: "https://example.com/later.mp3", expiresAt: baseNow + 20_000 }],
          { startPlaying: false },
        );
        expect(reqs).toHaveLength(0);
        nowSpy.mockReturnValue(baseNow + 15_000);
        player.play();
        expect(reqs).toHaveLength(1);
      } finally {
        nowSpy.mockRestore();
      }

      // replaceTracks no-op (from === to) returns early
      const reqCount = reqs.length;
      player.replaceTracks(0, 0, []);
      expect(reqs).toHaveLength(reqCount);

      // replaceTracks shifting index cancels pending request and reloads with preserved resumePosition
      player.setQueue(
        [
          { id: "p0", uri: "https://example.com/0.mp3" },
          { id: "p1", uri: "" },
        ],
        { startIndex: 1, startPlaying: false },
      );
      player.seekTo(12);
      player.replaceTracks(0, 1, [
        { id: "n0", uri: "https://example.com/n0.mp3" },
        { id: "n1", uri: "https://example.com/n1.mp3" },
      ]);
      expect(reqs.length).toBeGreaterThan(reqCount);

      // replaceTracks with same-length replacement strictly before currentIndex preserves pending request
      player.setQueue(
        [
          { id: "k0", uri: "https://example.com/k0.mp3" },
          { id: "k1", uri: "" },
        ],
        { startIndex: 1, startPlaying: false },
      );
      const pendingBefore = (
        player as unknown as { trackSource: { pending: { requestId: string } | null } }
      ).trackSource.pending?.requestId;
      player.replaceTracks(0, 1, [{ id: "k0-new", uri: "https://example.com/k0-new.mp3" }]);
      expect(
        (player as unknown as { trackSource: { pending: { requestId: string } | null } })
          .trackSource.pending?.requestId,
      ).toBe(pendingBefore);

      // reloadCurrentTrack with resumePosition > 0 seeks when track already has a URI
      player.setQueue([{ id: "real", uri: "https://example.com/real.mp3" }], {
        startPlaying: false,
      });
      (
        player as unknown as {
          reloadCurrentTrack: (autoplay: boolean, clearMetadata?: boolean, pos?: number) => void;
        }
      ).reloadCurrentTrack(false, false, 15);
      activeAudio().dispatch("loadedmetadata");
      expect(activeAudio().currentTime).toBe(15);

      // preloadNextIfNeeded exits early when autoplay is already preloading
      let autoReqId = "";
      player.addListener(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (e) => {
        autoReqId = e.requestId;
      });
      player.setQueue([{ id: "last", uri: "https://example.com/last.mp3" }]);
      player.setRepeatMode(RepeatMode.Autoplay);
      player.setAutoplayTrack(autoReqId, { id: "rec", uri: "https://example.com/rec.mp3" });
      const instancesBefore = MockAudio.instances.length;
      (player as unknown as { preloadNextIfNeeded: () => void }).preloadNextIfNeeded();
      expect(MockAudio.instances.length).toBe(instancesBefore);
    } finally {
      player.destroy();
      Object.defineProperty(globalThis, "navigator", { value: origNav, configurable: true });
    }
  });
});
