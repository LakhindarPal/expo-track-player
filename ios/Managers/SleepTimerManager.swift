import Foundation

final class SleepTimerManager {
  enum Mode: String {
    case duration
    case tracks
  }

  private(set) var mode: Mode?
  private(set) var remainingTracks: Int?
  private(set) var endTimestampMs: Double?
  private var cancelScheduled: (() -> Void)?

  var shouldPauseAtEnd: Bool {
    mode == .tracks && remainingTracks == 1
  }

  private let onPause: () -> Void
  private let onPauseAtEndChanged: (Bool) -> Void
  private let onStateChanged: ([String: Any]?) -> Void
  private let onTriggered: (String) -> Void
  private let clock: () -> Double
  private let schedule: (Double, @escaping () -> Void) -> () -> Void

  init(
    onPause: @escaping () -> Void,
    onPauseAtEndChanged: @escaping (Bool) -> Void,
    onStateChanged: @escaping ([String: Any]?) -> Void,
    onTriggered: @escaping (String) -> Void,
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

  func startDuration(_ durationSeconds: Double) {
    guard durationSeconds.isFinite, durationSeconds > 0 else {
      clear()
      return
    }
    cancelScheduledOnly()
    remainingTracks = nil
    onPauseAtEndChanged(false)

    let endMs = clock() + durationSeconds * 1000.0
    mode = .duration
    endTimestampMs = endMs
    onStateChanged(["mode": "duration", "endTimestamp": endMs])

    cancelScheduled = schedule(durationSeconds) { [weak self] in
      guard let self else { return }
      self.cancelScheduled = nil
      self.mode = nil
      self.endTimestampMs = nil
      self.remainingTracks = nil
      self.onStateChanged(nil)
      self.onPause()
      self.onTriggered("duration")
    }
  }

  func startTracks(_ count: Int) {
    guard count >= 1 else {
      clear()
      return
    }
    cancelScheduledOnly()
    endTimestampMs = nil
    mode = .tracks
    remainingTracks = count
    onPauseAtEndChanged(count == 1)
    onStateChanged(["mode": "tracks", "remainingTracks": count])
  }

  /// Decrements the active track counter on natural track completion.
  /// Returns `true` when the timer hit zero and paused playback.
  @discardableResult
  func onTrackCompleted(hasNextOrRepeat: Bool) -> Bool {
    guard mode == .tracks, let current = remainingTracks else { return false }
    let nextRemaining = current - 1

    if nextRemaining <= 0 {
      mode = nil
      endTimestampMs = nil
      remainingTracks = nil
      onPauseAtEndChanged(false)
      onStateChanged(nil)
      onPause()
      onTriggered("tracks")
      return true
    }

    if !hasNextOrRepeat {
      mode = nil
      endTimestampMs = nil
      remainingTracks = nil
      onPauseAtEndChanged(false)
      onStateChanged(nil)
      return false
    }

    remainingTracks = nextRemaining
    onPauseAtEndChanged(nextRemaining == 1)
    onStateChanged(["mode": "tracks", "remainingTracks": nextRemaining])
    return false
  }

  func clear() {
    cancelScheduledOnly()
    let wasActive = mode != nil
    mode = nil
    endTimestampMs = nil
    remainingTracks = nil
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
