import { SleepTimerController } from "../web/SleepTimerController";

describe("SleepTimerController Unit Tests", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("duration mode counts down wall-clock, pauses, clears state, and triggers", () => {
    jest.useFakeTimers();
    let now = 1_000_000;
    const callOrder: string[] = [];
    const onPause = jest.fn(() => callOrder.push("pause"));
    const onStateChanged = jest.fn((s) => callOrder.push(`state:${s?.mode ?? "null"}`));
    const onTriggered = jest.fn((m) => callOrder.push(`triggered:${m}`));
    const controller = new SleepTimerController(
      { onPause, onStateChanged, onTriggered },
      () => now,
    );

    controller.startDuration(10);
    expect(onStateChanged).toHaveBeenLastCalledWith({
      mode: "duration",
      endTimestamp: now + 10_000,
    });

    now += 9_999;
    jest.advanceTimersByTime(9_999);
    expect(onTriggered).not.toHaveBeenCalled();

    now += 1;
    jest.advanceTimersByTime(1);
    expect(onStateChanged).toHaveBeenLastCalledWith(null);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onTriggered).toHaveBeenCalledWith("duration");
    expect(callOrder).toEqual(["state:duration", "state:null", "pause", "triggered:duration"]);
    expect(controller.currentState).toBeNull();
  });

  test("tracks mode floors fractions, decrements on natural end, and triggers before advance", () => {
    const callOrder: string[] = [];
    const onPause = jest.fn(() => callOrder.push("pause"));
    const onStateChanged = jest.fn((s) =>
      callOrder.push(`state:${s ? `${s.mode}:${s.remainingTracks}` : "null"}`),
    );
    const onTriggered = jest.fn((m) => callOrder.push(`triggered:${m}`));
    const controller = new SleepTimerController({ onPause, onStateChanged, onTriggered });

    controller.startTracks(2.9);
    expect(controller.remainingTracks).toBe(2);
    expect(onStateChanged).toHaveBeenLastCalledWith({ mode: "tracks", remainingTracks: 2 });

    expect(controller.onTrackCompleted(true)).toBe(false);
    expect(controller.remainingTracks).toBe(1);
    expect(onStateChanged).toHaveBeenLastCalledWith({ mode: "tracks", remainingTracks: 1 });
    expect(onTriggered).not.toHaveBeenCalled();

    expect(controller.onTrackCompleted(true)).toBe(true);
    expect(controller.currentState).toBeNull();
    expect(onStateChanged).toHaveBeenLastCalledWith(null);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onTriggered).toHaveBeenCalledWith("tracks");
    expect(callOrder).toEqual([
      "state:tracks:2",
      "state:tracks:1",
      "state:null",
      "pause",
      "triggered:tracks",
    ]);
  });

  test("last track ending with RepeatMode.None clears silently unless counter hit 0", () => {
    const onPause = jest.fn();
    const onStateChanged = jest.fn();
    const onTriggered = jest.fn();
    const controller = new SleepTimerController({ onPause, onStateChanged, onTriggered });

    controller.startTracks(3);
    expect(controller.onTrackCompleted(false)).toBe(false);
    expect(controller.currentState).toBeNull();
    expect(onStateChanged).toHaveBeenLastCalledWith(null);
    expect(onTriggered).not.toHaveBeenCalled();
    expect(onPause).not.toHaveBeenCalled();

    controller.startTracks(1);
    expect(controller.onTrackCompleted(false)).toBe(true);
    expect(controller.currentState).toBeNull();
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onTriggered).toHaveBeenCalledWith("tracks");
  });

  test("invalid inputs clear active timer and replacing timer is atomic", () => {
    jest.useFakeTimers();
    const onPause = jest.fn();
    const onStateChanged = jest.fn();
    const onTriggered = jest.fn();
    const controller = new SleepTimerController({ onPause, onStateChanged, onTriggered });

    controller.startDuration(5);
    controller.startTracks(2); // atomically replaces duration timer
    jest.advanceTimersByTime(10_000);
    expect(onTriggered).not.toHaveBeenCalled();
    expect(controller.remainingTracks).toBe(2);

    controller.startDuration(2); // atomically replaces tracks timer
    expect(controller.onTrackCompleted(true)).toBe(false);
    expect(controller.currentState?.mode).toBe("duration");

    for (const invalid of [0, -5, Number.NaN, Infinity, -Infinity]) {
      controller.startDuration(5);
      onStateChanged.mockClear();
      controller.startDuration(invalid);
      expect(controller.currentState).toBeNull();
      expect(onStateChanged).toHaveBeenCalledWith(null);
    }

    for (const invalid of [0.5, -1, Number.NaN, Infinity, -Infinity]) {
      controller.startTracks(1);
      onStateChanged.mockClear();
      controller.startTracks(invalid);
      expect(controller.currentState).toBeNull();
      expect(onStateChanged).toHaveBeenCalledWith(null);
    }

    // Redundant clear does not emit
    onStateChanged.mockClear();
    controller.clear();
    expect(onStateChanged).not.toHaveBeenCalled();
  });

  test("chunks duration timers exceeding 32-bit setTimeout limit without firing early", () => {
    jest.useFakeTimers();
    const baseNow = 1_000_000;
    const onPause = jest.fn();
    const onStateChanged = jest.fn();
    const onTriggered = jest.fn();
    // Tie controller clock to fake timer clock so elapsed deltas update inside chunk callbacks
    jest.setSystemTime(baseNow);
    const controller = new SleepTimerController({ onPause, onStateChanged, onTriggered }, () =>
      Date.now(),
    );

    const thirtyDaysSeconds = 30 * 86_400;
    controller.startDuration(thirtyDaysSeconds);
    jest.advanceTimersByTime(2_147_483_647);
    expect(onTriggered).not.toHaveBeenCalled();

    const remainingMs = thirtyDaysSeconds * 1000 - 2_147_483_647;
    jest.advanceTimersByTime(remainingMs - 1);
    expect(onTriggered).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onTriggered).toHaveBeenCalledWith("duration");
  });
});
