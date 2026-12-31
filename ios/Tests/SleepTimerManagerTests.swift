import Testing

@testable import ExpoTrackPlayer

@Suite("SleepTimerManager")
struct SleepTimerManagerTests {
  @Test("duration mode replaces atomically, pauses, clears, and triggers")
  func durationMode() {
    var nowMs = 1_000.0
    var paused = 0
    var cancelledCount = 0
    var scheduledAction: (() -> Void)?
    var lastDelaySeconds: Double?
    var lastState: SleepTimerState?
    var triggered: [SleepTimerMode] = []

    let manager = SleepTimerManager(
      onPause: { paused += 1 },
      onPauseAtEndChanged: { _ in },
      onStateChanged: { lastState = $0 },
      onTriggered: { triggered.append($0) },
      clock: { nowMs },
      schedule: { delaySeconds, action in
        lastDelaySeconds = delaySeconds
        scheduledAction = action
        return { cancelledCount += 1 }
      }
    )

    manager.startDuration(10.0)
    #expect(lastDelaySeconds == 10.0)
    #expect(lastState == .duration(endTimestamp: 11_000.0))

    nowMs = 2_000.0
    manager.startDuration(5.0)
    #expect(lastDelaySeconds == 5.0)
    #expect(cancelledCount == 1)
    #expect(lastState == .duration(endTimestamp: 7_000.0))

    scheduledAction?()
    #expect(paused == 1)
    #expect(triggered == [.duration])
    #expect(lastState == nil)
  }

  @Test("tracks mode toggles actionAtItemEnd and stops before advancing")
  func tracksMode() {
    var paused = 0
    var pauseAtEndHistory: [Bool] = []
    var triggered: [SleepTimerMode] = []

    let manager = SleepTimerManager(
      onPause: { paused += 1 },
      onPauseAtEndChanged: { pauseAtEndHistory.append($0) },
      onStateChanged: { _ in },
      onTriggered: { triggered.append($0) }
    )

    manager.startTracks(2)
    #expect(!manager.shouldPauseAtEnd)

    #expect(!manager.onTrackCompleted(hasNextOrRepeat: true))
    #expect(manager.shouldPauseAtEnd)
    #expect(triggered.isEmpty)

    #expect(manager.onTrackCompleted(hasNextOrRepeat: true))
    #expect(!manager.shouldPauseAtEnd)
    #expect(manager.remainingTracks == nil)
    #expect(paused == 1)
    #expect(triggered == [.tracks])
    #expect(pauseAtEndHistory == [false, true, false])
  }

  @Test("last track without repeat clears silently unless counter hit zero")
  func lastTrackWithoutRepeat() {
    var paused = 0
    var triggered: [SleepTimerMode] = []

    let manager = SleepTimerManager(
      onPause: { paused += 1 },
      onPauseAtEndChanged: { _ in },
      onStateChanged: { _ in },
      onTriggered: { triggered.append($0) }
    )

    manager.startTracks(3)
    #expect(!manager.onTrackCompleted(hasNextOrRepeat: false))
    #expect(manager.remainingTracks == nil)
    #expect(triggered.isEmpty)
    #expect(paused == 0)

    manager.startTracks(1)
    #expect(manager.onTrackCompleted(hasNextOrRepeat: false))
    #expect(triggered == [.tracks])
    #expect(paused == 1)
  }

  @Test("replacing or clearing tracks(1) resets pauseAtEnd to false")
  func resetsPauseAtEndOnReplaceAndClear() {
    var pauseAtEndHistory: [Bool] = []
    let manager = SleepTimerManager(
      onPause: {},
      onPauseAtEndChanged: { pauseAtEndHistory.append($0) },
      onStateChanged: { _ in },
      onTriggered: { _ in },
      schedule: { _, _ in {} }
    )

    manager.startTracks(1)
    #expect(manager.shouldPauseAtEnd)

    manager.startDuration(10.0)
    #expect(!manager.shouldPauseAtEnd)

    manager.startTracks(1)
    #expect(manager.shouldPauseAtEnd)

    manager.clear()
    #expect(!manager.shouldPauseAtEnd)
    #expect(pauseAtEndHistory == [true, false, true, false])
  }

  @Test("clamps huge durations and clears cleanly on invalid inputs")
  func hugeDurationAndInvalidInputs() {
    var lastState: SleepTimerState?
    var lastDelay: Double?
    var cancelCount = 0

    let manager = SleepTimerManager(
      onPause: {},
      onPauseAtEndChanged: {},
      onStateChanged: { lastState = $0 },
      onTriggered: { _ in },
      clock: { 1_000.0 },
      schedule: { delay, _ in
        lastDelay = delay
        return { cancelCount += 1 }
      }
    )

    let oneYearSeconds = 365.0 * 24.0 * 60.0 * 60.0
    manager.startDuration(.greatestFiniteMagnitude)
    #expect(lastDelay == oneYearSeconds)
    #expect(lastState == .duration(endTimestamp: 1_000.0 + oneYearSeconds * 1000.0))

    for bad in [0.0, -5.0, .nan, .infinity, -.infinity] {
      manager.startDuration(5.0)
      let before = cancelCount
      manager.startDuration(bad)
      #expect(cancelCount == before + 1)
      #expect(lastState == nil)
    }

    manager.startTracks(1)
    manager.startTracks(0)
    #expect(!manager.shouldPauseAtEnd)
    #expect(lastState == nil)

    manager.startTracks(1)
    manager.startTracks(-2)
    #expect(!manager.shouldPauseAtEnd)
    #expect(lastState == nil)
  }
}
