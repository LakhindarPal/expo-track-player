import { SleepTimerController } from "../web/SleepTimerController";

describe("SleepTimerController Unit Tests", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("duration mode counts down wall-clock, pauses, clears state, and triggers", () => {
    jest.useFakeTimers();
    const now = 1_000_000;
    const onPause = jest.fn();
    const onStateChanged = jest.fn();
    const onTriggered = jest.fn();
    const controller = new SleepTimerController(
      { onPause, onStateChanged, onTriggered },
      () => now,
    );

    controller.startDuration(10);
    expect(onStateChanged).toHaveBeenLastCalledWith({
      mode: "duration",
      endTimestamp: now + 10_000,
    });

    jest.advanceTimersByTime(9_999);
    expect(onTriggered).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(onStateChanged).toHaveBeenLastCalledWith(null);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onTriggered).toHaveBeenCalledWith("duration");
    expect(controller.currentState).toBeNull();
  });

  test("tracks mode floors fractions, decrements on natural end, and triggers before advance", () => {
    const onPause = jest.fn();
    const onStateChanged = jest.fn();
    const onTriggered = jest.fn();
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
  });

  test("last track ending with RepeatMode.None clears silently unless counter hit 0", () => {
    const onPause = jest.fn();
    const onStateChanged = jest.fn();
    const onTriggered = jest.fn();
    const controller = new SleepTimerController({ onPause, onStateChanged, onTriggered });

    controller.startTracks(3);
    expect(controller.onTrackCompleted(false)).toBe(false);
    expect(controller.currentState).toBeNull();
    expect(onTriggered).not.toHaveBeenCalled();
    expect(onPause).not.toHaveBeenCalled();

    controller.startTracks(1);
    expect(controller.onTrackCompleted(false)).toBe(true);
    expect(controller.currentState).toBeNull();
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

    controller.startDuration(0);
    expect(controller.currentState).toBeNull();

    controller.startTracks(1);
    controller.startTracks(0.5);
    expect(controller.currentState).toBeNull();

    // Redundant clear does not emit
    onStateChanged.mockClear();
    controller.clear();
    expect(onStateChanged).not.toHaveBeenCalled();
  });
});
