import type { Track } from "../types/options";

import { TrackSourceController, type TrackSourceCallbacks } from "../web/TrackSourceController";

const track = (overrides: Partial<Track> = {}): Track => ({
  id: "t1",
  uri: "https://example.com/1.mp3",
  ...overrides,
});

const activeControllers: TrackSourceController[] = [];

function createHarness(timeoutMs = 10_000) {
  const callbacks: jest.Mocked<TrackSourceCallbacks> = {
    onRequest: jest.fn(),
    onWaiting: jest.fn(),
    onResolved: jest.fn(),
    onFailed: jest.fn(),
  };
  const controller = new TrackSourceController(callbacks, timeoutMs);
  controller.hasListener = true;
  activeControllers.push(controller);
  return { controller, callbacks };
}

describe("TrackSourceController", () => {
  afterEach(() => {
    while (activeControllers.length > 0) {
      activeControllers.pop()?.cancel();
    }
    jest.useRealTimers();
  });

  test("returns null for normal tracks and skips proactive refresh when no listener", () => {
    const { controller } = createHarness();
    expect(controller.needsProactiveRefresh(0, track(), 1_000)).toBeNull();
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 20_000 }), 5_000)).toBeNull();

    controller.hasListener = false;
    expect(controller.needsProactiveRefresh(0, track({ uri: "" }), 1_000)).toBeNull();
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 5_000 }), 5_000)).toBeNull();
    expect(controller.canRetryError(0)).toBe(false);
  });

  test("detects missing and expired URIs within 10s lead window and guards against re-looping", () => {
    const { controller, callbacks } = createHarness();
    expect(controller.needsProactiveRefresh(0, track({ uri: "  " }), 1_000)).toBe("missing");
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 11_000 }), 1_000)).toBe(
      "expired",
    );

    controller.request({
      index: 0,
      reason: "expired",
      resumePosition: 0,
      wasPlaying: true,
      track: track({ expiresAt: 1_000 }),
    });
    expect(callbacks.onWaiting).toHaveBeenCalledTimes(1);
    expect(callbacks.onRequest).toHaveBeenCalledTimes(1);
    expect(callbacks.onRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        index: 0,
        reason: "expired",
        resumePosition: 0,
        wasPlaying: true,
        requestId: expect.any(String),
      }),
    );

    // Same load attempt won't loop proactively again
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 1_000 }), 5_000)).toBeNull();

    // resetProactiveAttempt clears only proactive guard for that track
    controller.resetProactiveAttempt(0, track({ expiresAt: 1_000 }));
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 1_000 }), 5_000)).toBe("expired");

    // Resetting attempt state allows future loads of the same slot to refresh again
    controller.resetAttemptState();
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 1_000 }), 5_000)).toBe("expired");
  });

  test("allows max 1 reactive error retry per load attempt and keys by track id fallback to index", () => {
    const { controller } = createHarness();
    expect(controller.canRetryError(-1)).toBe(false);
    expect(controller.canRetryError(1, track({ id: "song-a" }))).toBe(true);

    controller.request({
      index: 1,
      reason: "error",
      resumePosition: 42,
      wasPlaying: true,
      error: { code: "network", message: "HTTP 403" },
      track: track({ id: "song-a" }),
    });
    // Track id moved to index 0 still remembers error retry was spent
    expect(controller.canRetryError(0, track({ id: "song-a" }))).toBe(false);
    expect(controller.canRetryError(2, track({ id: "song-b" }))).toBe(true);

    // No id falls back to index key
    const noId = { uri: "https://example.com/noid.mp3" } as Track;
    controller.request({
      index: 3,
      reason: "error",
      resumePosition: 0,
      wasPlaying: false,
      track: noId,
    });
    expect(controller.canRetryError(3, noId)).toBe(false);
    expect(controller.canRetryError(4, noId)).toBe(true);

    controller.resetAttemptState();
    expect(controller.canRetryError(1, track({ id: "song-a" }))).toBe(true);
  });

  test("resolves valid patch, ignores stale requestId, and fails on null, empty, blank, or non-string uri", () => {
    const { controller, callbacks } = createHarness();
    controller.request({ index: 0, reason: "missing", resumePosition: 0, wasPlaying: true });
    const reqId = callbacks.onRequest.mock.calls[0][0].requestId;

    controller.resolve("stale-id", { uri: "https://example.com/bad.mp3" });
    expect(callbacks.onResolved).not.toHaveBeenCalled();

    controller.resolve(reqId, { uri: "https://example.com/fresh.mp3", expiresAt: 99_999 });
    expect(callbacks.onResolved).toHaveBeenCalledTimes(1);
    expect(callbacks.onResolved).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: reqId, index: 0 }),
      { uri: "https://example.com/fresh.mp3", expiresAt: 99_999 },
    );

    const invalidPatches: unknown[] = [null, { uri: "" }, { uri: "   " }, { uri: 12345 }];
    invalidPatches.forEach((patch, i) => {
      controller.resetAttemptState();
      controller.request({ index: 0, reason: "missing", resumePosition: 0, wasPlaying: true });
      const id = callbacks.onRequest.mock.calls[i + 1][0].requestId;
      controller.resolve(id, patch as never);
      expect(callbacks.onFailed).toHaveBeenCalledTimes(i + 1);
      expect(callbacks.onFailed).toHaveBeenLastCalledWith(
        expect.objectContaining({ requestId: id, index: 0, reason: "missing" }),
      );
    });
  });

  test("safety timeout fails pending request, ignores late resolve, and cancel prevents timeout firing", () => {
    jest.useFakeTimers();
    const { controller, callbacks } = createHarness(5_000);

    controller.request({
      index: 0,
      reason: "expired",
      resumePosition: 0,
      wasPlaying: true,
      track: track({ expiresAt: 1_000 }),
    });
    const timedOutId = callbacks.onRequest.mock.calls[0][0].requestId;
    jest.advanceTimersByTime(4_999);
    expect(callbacks.onFailed).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(callbacks.onFailed).toHaveBeenCalledTimes(1);
    controller.resolve(timedOutId, { uri: "https://example.com/too-late.mp3" });
    expect(callbacks.onResolved).not.toHaveBeenCalled();

    controller.resetAttemptState();
    controller.request({
      index: 0,
      reason: "expired",
      resumePosition: 0,
      wasPlaying: true,
      track: track({ expiresAt: 1_000 }),
    });
    controller.cancel();
    jest.advanceTimersByTime(10_000);
    expect(callbacks.onFailed).toHaveBeenCalledTimes(1);
  });

  test("handles exact 10s expiry boundary, non-finite expiresAt, and numeric asset uris", () => {
    const { controller } = createHarness();
    // Exact boundary: expiresAt - 10_000 triggers "expired"; 1ms earlier returns null
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 11_000 }), 1_000)).toBe(
      "expired",
    );
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 11_001 }), 1_000)).toBeNull();
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: 10_999 }), 1_000)).toBe(
      "expired",
    );

    // Non-finite expiresAt values are ignored
    expect(controller.needsProactiveRefresh(0, track({ expiresAt: Number.NaN }), 1_000)).toBeNull();
    expect(
      controller.needsProactiveRefresh(0, track({ expiresAt: Number.POSITIVE_INFINITY }), 1_000),
    ).toBeNull();
    expect(
      controller.needsProactiveRefresh(0, track({ expiresAt: Number.NEGATIVE_INFINITY }), 1_000),
    ).toBeNull();

    // Numeric require(...) asset IDs are not treated as missing
    expect(controller.needsProactiveRefresh(0, track({ uri: 42 }), 1_000)).toBeNull();
  });

  test("supports metadata-only patch, ignores duplicate resolve, and supersedes older request", () => {
    jest.useFakeTimers();
    const { controller, callbacks } = createHarness(5_000);

    controller.request({ index: 0, reason: "expired", resumePosition: 5, wasPlaying: false });
    const firstId = callbacks.onRequest.mock.calls[0][0].requestId;

    // Second request supersedes the first and cancels its timeout
    controller.request({ index: 1, reason: "missing", resumePosition: 0, wasPlaying: true });
    const secondId = callbacks.onRequest.mock.calls[1][0].requestId;

    controller.resolve(firstId, { uri: "https://example.com/stale.mp3" });
    expect(callbacks.onResolved).not.toHaveBeenCalled();

    // Metadata-only patch (headers without uri) is valid
    controller.resolve(secondId, { headers: { Authorization: "Bearer fresh" } });
    // Duplicate resolve on same requestId is ignored
    controller.resolve(secondId, { uri: "https://example.com/duplicate.mp3" });
    expect(callbacks.onResolved).toHaveBeenCalledTimes(1);
    expect(callbacks.onResolved).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: secondId, index: 1 }),
      { headers: { Authorization: "Bearer fresh" } },
    );

    // Advancing past timeout does not fail already-resolved or superseded requests
    jest.advanceTimersByTime(10_000);
    expect(callbacks.onFailed).not.toHaveBeenCalled();
  });
});
