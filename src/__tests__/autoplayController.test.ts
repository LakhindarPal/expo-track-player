import { RepeatMode, type Track } from "../types/options";
import { AutoplayController, type AutoplayCallbacks } from "../web/AutoplayController";

const track = (id: string): Track => ({ id, uri: `${id}.mp3` });

function createHarness(waitTimeoutMs = 10_000) {
  const callbacks: jest.Mocked<AutoplayCallbacks> = {
    onRequestTrack: jest.fn(),
    onPreload: jest.fn(),
    onCancelPreload: jest.fn(),
    onPromote: jest.fn(),
    onWaitingForNext: jest.fn(),
    onEndedWithoutTrack: jest.fn(),
    onTrackChanged: jest.fn(),
  };
  const controller = new AutoplayController(callbacks, waitTimeoutMs);
  return { controller, callbacks };
}

describe("AutoplayController Edge Cases", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("does not request when mode is not Autoplay, index < 0, or not last track", () => {
    const { controller, callbacks } = createHarness();

    controller.evaluate({
      repeatMode: RepeatMode.Queue,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: -1,
      currentTrack: null,
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: false,
    });

    expect(callbacks.onRequestTrack).not.toHaveBeenCalled();
    expect(controller.state).toBe("inactive");
  });

  test("requests once and deduplicates identical (currentIndex, trackId, queueVersion)", () => {
    const { controller, callbacks } = createHarness();
    const params = {
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 1,
      currentTrack: track("last"),
      queueVersion: 3,
      isLastInPlaybackOrder: true,
    };

    controller.evaluate(params);
    controller.evaluate(params);

    expect(callbacks.onRequestTrack).toHaveBeenCalledTimes(1);
    expect(callbacks.onRequestTrack).toHaveBeenNthCalledWith(1, expect.any(String), 1);
    expect(controller.state).toBe("requested");

    // Switching away from Autoplay cancels active request
    controller.evaluate({ ...params, repeatMode: RepeatMode.None });
    expect(controller.state).toBe("inactive");

    // Duplicate track id at a different queue index triggers a separate request with distinct requestId
    controller.evaluate({ ...params, currentIndex: 1 });
    controller.evaluate({ ...params, currentIndex: 2 });
    expect(callbacks.onRequestTrack).toHaveBeenCalledTimes(3);
    expect(callbacks.onRequestTrack).toHaveBeenNthCalledWith(2, expect.any(String), 1);
    expect(callbacks.onRequestTrack).toHaveBeenNthCalledWith(3, expect.any(String), 2);
    const ids = callbacks.onRequestTrack.mock.calls.map((c) => c[0]);
    expect(new Set(ids).size).toBe(3);
  });

  test("preloads on valid setTrack and ignores stale or duplicate requestIds", () => {
    const { controller, callbacks } = createHarness();
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    const reqId = callbacks.onRequestTrack.mock.calls[0][0];

    controller.setTrack("wrong-id", track("stale"));
    expect(callbacks.onPreload).not.toHaveBeenCalled();
    expect(controller.state).toBe("requested");

    controller.setTrack(reqId, track("rec"));
    expect(controller.state).toBe("preloading");
    expect(callbacks.onPreload).toHaveBeenCalledTimes(1);
    expect(callbacks.onPreload).toHaveBeenCalledWith(track("rec"));

    // Duplicate call with the exact same reqId after entering preloading is ignored
    controller.setTrack(reqId, track("dup"));
    expect(callbacks.onPreload).toHaveBeenCalledTimes(1);
    expect(controller.pendingTrack?.id).toBe("rec");

    // Different stale ID is also ignored
    controller.setTrack("another-stale", track("stale2"));
    expect(callbacks.onPreload).toHaveBeenCalledTimes(1);
    expect(controller.pendingTrack?.id).toBe("rec");
  });

  test("declining with null transitions to exhausted when idle and ends queue when waiting-for-next", () => {
    const { controller, callbacks } = createHarness();
    const params = {
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    };
    controller.evaluate(params);
    const req1 = callbacks.onRequestTrack.mock.calls[0][0];
    controller.setTrack(req1, null);
    expect(controller.state).toBe("exhausted");
    expect(callbacks.onEndedWithoutTrack).not.toHaveBeenCalled();
    expect(controller.onQueueEnded()).toBe(false);
    expect(controller.onManualNext()).toBe(false);
    controller.evaluate(params);
    expect(controller.state).toBe("exhausted");
    expect(callbacks.onRequestTrack).toHaveBeenCalledTimes(1);

    // Cancel and re-request, then press next() before declining
    controller.cancel();
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 2,
      isLastInPlaybackOrder: true,
    });
    const req2 = callbacks.onRequestTrack.mock.calls[1][0];
    expect(controller.onManualNext()).toBe(true);
    expect(controller.state).toBe("waiting-for-next");
    expect(callbacks.onWaitingForNext).toHaveBeenCalledTimes(1);
    // Repeated next() while waiting is idempotent
    expect(controller.onManualNext()).toBe(true);
    expect(callbacks.onWaitingForNext).toHaveBeenCalledTimes(1);

    controller.setTrack(req2, null);
    expect(controller.state).toBe("inactive");
    expect(callbacks.onEndedWithoutTrack).toHaveBeenCalledTimes(1);
  });

  test("onManualNext promotes immediately when preloading or after async response arrives", () => {
    const { controller, callbacks } = createHarness();
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    const req1 = callbacks.onRequestTrack.mock.calls[0][0];
    controller.setTrack(req1, track("rec1"));

    expect(controller.onManualNext()).toBe(true);
    expect(callbacks.onPromote).toHaveBeenCalledTimes(1);
    expect(callbacks.onPromote).toHaveBeenNthCalledWith(1, track("rec1"));
    expect(controller.pendingTrack).toBeNull();
    expect(controller.state).toBe("inactive");

    // Now test waiting path
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 1,
      currentTrack: track("rec1"),
      queueVersion: 2,
      isLastInPlaybackOrder: true,
    });
    const req2 = callbacks.onRequestTrack.mock.calls[1][0];
    expect(controller.onManualNext()).toBe(true);
    expect(controller.state).toBe("waiting-for-next");
    expect(callbacks.onWaitingForNext).toHaveBeenCalledTimes(1);

    controller.setTrack(req2, track("rec2"));
    expect(callbacks.onPromote).toHaveBeenCalledTimes(2);
    expect(callbacks.onPromote).toHaveBeenNthCalledWith(2, track("rec2"));
    expect(controller.pendingTrack).toBeNull();
    expect(controller.state).toBe("inactive");
  });

  test("waiting-for-next safety timeout ends playback if listener never responds", () => {
    jest.useFakeTimers();
    const { controller, callbacks } = createHarness(5000);

    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    controller.onManualNext();
    expect(controller.state).toBe("waiting-for-next");

    jest.advanceTimersByTime(4999);
    expect(callbacks.onEndedWithoutTrack).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(callbacks.onEndedWithoutTrack).toHaveBeenCalledTimes(1);
    expect(controller.state).toBe("inactive");
  });

  test("cancel drops preload, clears timeout, and invalidates pending requestId", () => {
    jest.useFakeTimers();
    const { controller, callbacks } = createHarness(5000);

    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    const req1 = callbacks.onRequestTrack.mock.calls[0][0];
    controller.setTrack(req1, track("rec"));
    controller.cancel();
    expect(callbacks.onCancelPreload).toHaveBeenCalledTimes(1);
    expect(controller.state).toBe("inactive");
    controller.setTrack(req1, track("late1"));
    expect(callbacks.onPreload).toHaveBeenCalledTimes(1);
    expect(callbacks.onPromote).not.toHaveBeenCalled();

    // Timeout after cancel must not fire and req2 is invalidated
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 2,
      isLastInPlaybackOrder: true,
    });
    const req2 = callbacks.onRequestTrack.mock.calls[1][0];
    controller.onManualNext();
    controller.cancel();
    controller.setTrack(req2, track("late2"));
    jest.advanceTimersByTime(10_000);
    expect(callbacks.onPromote).not.toHaveBeenCalled();
    expect(callbacks.onEndedWithoutTrack).not.toHaveBeenCalled();
  });

  test("onQueueEnded promotes when preloading and waits when requested", () => {
    jest.useFakeTimers();
    const { controller, callbacks } = createHarness(5_000);
    expect(controller.onQueueEnded()).toBe(false);

    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    const req = callbacks.onRequestTrack.mock.calls[0][0];
    expect(controller.onQueueEnded()).toBe(true);
    expect(controller.state).toBe("waiting-for-next");
    expect(callbacks.onWaitingForNext).toHaveBeenCalledTimes(1);

    controller.setTrack(req, track("rec"));
    expect(controller.state).toBe("inactive");
    expect(callbacks.onPromote).toHaveBeenNthCalledWith(1, track("rec"));
    jest.advanceTimersByTime(10_000);
    expect(callbacks.onEndedWithoutTrack).not.toHaveBeenCalled();

    // Natural end while preloading promotes immediately
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 1,
      currentTrack: track("rec"),
      queueVersion: 2,
      isLastInPlaybackOrder: true,
    });
    const req2 = callbacks.onRequestTrack.mock.calls[1][0];
    controller.setTrack(req2, track("rec2"));
    expect(controller.onQueueEnded()).toBe(true);
    expect(callbacks.onPromote).toHaveBeenNthCalledWith(2, track("rec2"));
  });

  test("onTrackChanged emits on preload, clears on cancel/promote, and avoids duplicates/waiting flash", () => {
    const { controller, callbacks } = createHarness();
    const rec = track("rec");

    // Cancel while idle/requested does not emit null
    controller.cancel();
    expect(callbacks.onTrackChanged).not.toHaveBeenCalled();

    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    const req1 = callbacks.onRequestTrack.mock.calls[0][0];
    controller.setTrack("stale", track("bad"));
    expect(callbacks.onTrackChanged).not.toHaveBeenCalled();

    controller.setTrack(req1, rec);
    expect(callbacks.onTrackChanged).toHaveBeenLastCalledWith(rec);

    // Repeated evaluate while preloading does not duplicate onTrackChanged
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 1,
      isLastInPlaybackOrder: true,
    });
    expect(callbacks.onTrackChanged).toHaveBeenCalledTimes(1);

    controller.cancel();
    expect(callbacks.onTrackChanged).toHaveBeenLastCalledWith(null);
    expect(callbacks.onTrackChanged).toHaveBeenCalledTimes(2);
    // Repeated cancel does not emit duplicate null
    controller.cancel();
    expect(callbacks.onTrackChanged).toHaveBeenCalledTimes(2);

    // Waiting-for-next immediate promotion must not flash the track
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 0,
      currentTrack: track("1"),
      queueVersion: 2,
      isLastInPlaybackOrder: true,
    });
    const req2 = callbacks.onRequestTrack.mock.calls[1][0];
    controller.onManualNext();
    controller.setTrack(req2, track("rec2"));
    expect(callbacks.onTrackChanged).toHaveBeenCalledTimes(2);

    // Promote from preloading emits track then null
    controller.evaluate({
      repeatMode: RepeatMode.Autoplay,
      currentIndex: 1,
      currentTrack: track("rec2"),
      queueVersion: 3,
      isLastInPlaybackOrder: true,
    });
    const req3 = callbacks.onRequestTrack.mock.calls[2][0];
    const rec3 = track("rec3");
    controller.setTrack(req3, rec3);
    controller.onManualNext();
    expect(callbacks.onTrackChanged).toHaveBeenNthCalledWith(3, rec3);
    expect(callbacks.onTrackChanged).toHaveBeenNthCalledWith(4, null);
  });
});
