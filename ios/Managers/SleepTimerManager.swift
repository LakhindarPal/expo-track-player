import Foundation

final class SleepTimerManager {
  private(set) var state: SleepTimerState?
  private var cancelScheduled: (() -> Void)?

  var remainingTracks: Int? {
    if case .tracks(let count) = state { return count }
    return nil
  }

  var shouldPauseAtEnd: Bool {
    if case .tracks(let count) = state { return count == 1 }
    return false
  }

  private let onPause: () -> Void
  private let onPauseAtEndChanged: (Bool) -> Void
  private let onStateChanged: (SleepTimerState?) -> Void
  private let onTriggered: (SleepTimerMode) -> Void
  private let clock: () -> Double
  private let schedule: (Double, @escaping () -> Void) -> () -> Void

  init(
    onPause: @escaping () -> Void,
    onPauseAtEndChanged: @escaping (Bool) -> Void,
    onStateChanged: @escaping (SleepTimerState?) -> Void,
    onTriggered: @escaping (SleepTimerMode) -> Void,
    clock: @escaping () -> Double = { Date().timeIntervalSince1970 * 1000.0 },
    schedule: @escaping (Double, @escaping () -> Void) -> () -> Void = SleepTimerManager.defaultScheduler
  ) {
    self.onPause = onPause
    self.onPauseAtEndChanged = onPauseAtEndChanged
    self.onStateChanged = onStateChanged
    self.onTriggered = onTriggered
    self.clock = clock
    self.schedule = schedule
  }

  private static let maxDelaySeconds: Double = 365.0 * 24.0 * 60.0 * 60.0

  func startDuration(_ durationSeconds: Double) {
    guard durationSeconds.isFinite, durationSeconds > 0 else {
      clear()
      return
    }
    cancelScheduledOnly()
    onPauseAtEndChanged(false)

    let clampedSeconds = min(durationSeconds, Self.maxDelaySeconds)
    let endMs = clock() + clampedSeconds * 1000.0
    let nextState = SleepTimerState.duration(endTimestamp: endMs)
    state = nextState
    onStateChanged(nextState)

    cancelScheduled = schedule(clampedSeconds) { [weak self] in
      guard let self else { return }
      self.cancelScheduled = nil
      self.state = nil
      self.onStateChanged(nil)
      self.onPause()
      self.onTriggered(.duration)
    }
  }

  func startTracks(_ count: Int) {
    guard count >= 1 else {
      clear()
      return
    }
    cancelScheduledOnly()
    let nextState = SleepTimerState.tracks(remainingTracks: count)
    state = nextState
    onPauseAtEndChanged(count == 1)
    onStateChanged(nextState)
  }

  /// Decrements the active track counter on natural track completion.
  /// Returns `true` when the timer hit zero and paused playback.
  @discardableResult
  func onTrackCompleted(hasNextOrRepeat: Bool) -> Bool {
    guard case .tracks(let current) = state else { return false }
    let nextRemaining = current - 1

    if nextRemaining <= 0 {
      state = nil
      onPauseAtEndChanged(false)
      onStateChanged(nil)
      onPause()
      onTriggered(.tracks)
      return true
    }

    if !hasNextOrRepeat {
      state = nil
      onPauseAtEndChanged(false)
      onStateChanged(nil)
      return false
    }

    let nextState = SleepTimerState.tracks(remainingTracks: nextRemaining)
    state = nextState
    onPauseAtEndChanged(nextRemaining == 1)
    onStateChanged(nextState)
    return false
  }

  func clear() {
    cancelScheduledOnly()
    let wasActive = state != nil
    state = nil
    onPauseAtEndChanged(false)
    if wasActive {
      onStateChanged(nil)
    }
  }

  private func cancelScheduledOnly() {
    cancelScheduled?()
    cancelScheduled = nil
  }

  private static func defaultScheduler(_ delaySeconds: Double, _ action: @escaping () -> Void) -> () -> Void {
    let timer = Timer(timeInterval: delaySeconds, repeats: false) { _ in action() }
    RunLoop.main.add(timer, forMode: .common)
    return { timer.invalidate() }
  }
}
