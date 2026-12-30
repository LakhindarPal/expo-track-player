import Foundation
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
    var lastState: SleepTimerState?
    var triggered: [SleepTimerMode] = []

    let manager = SleepTimerManager(
      onPause: { paused += 1 },
      onPauseAtEndChanged: { _ in },
      onStateChanged: { lastState = $0 },
      onTriggered: { triggered.append($0) },
      clock: { nowMs },
      schedule: { _, action in
        scheduledAction = action
        return { cancelledCount += 1 }
      }
    )

    manager.startDuration(10.0)
    #expect(lastState == .duration(endTimestamp: 11_000.0))

    nowMs = 2_000.0
    manager.startDuration(5.0)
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
}
