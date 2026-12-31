import AVFoundation
import Foundation

final class TrackSourceManager {
  struct Request {
    let requestId: String
    let index: Int
    let reason: TrackSourceRequestReason
    var resumeTime: Double
    var wasPlaying: Bool
    let errorCode: PlaybackErrorCode?
    let errorMessage: String?
  }

  var hasListener: Bool = false
  private(set) var pending: Request?

  private var attemptedProactiveKey: String?
  private var attemptedErrorKey: String?
  private var cancelTimeout: (() -> Void)?

  private let onRequest: (Request) -> Void
  private let onWaiting: () -> Void
  private let onResolved: (Request, TrackSourcePatch) -> Void
  private let onFailed: (Request) -> Void
  private let clock: () -> Double
  private let schedule: (Double, @escaping () -> Void) -> () -> Void

  private static let expiryLeadMs: Double = 10_000
  static let timeoutSeconds: Double = 10.0
  private static let retryableHttpCodes: Set<Int> = [401, 403, 410]

  init(
    onRequest: @escaping (Request) -> Void,
    onWaiting: @escaping () -> Void,
    onResolved: @escaping (Request, TrackSourcePatch) -> Void,
    onFailed: @escaping (Request) -> Void,
    clock: @escaping () -> Double = { Date().timeIntervalSince1970 * 1000.0 },
    schedule: @escaping (Double, @escaping () -> Void) -> () -> Void = TrackSourceManager.defaultScheduler
  ) {
    self.onRequest = onRequest
    self.onWaiting = onWaiting
    self.onResolved = onResolved
    self.onFailed = onFailed
    self.clock = clock
    self.schedule = schedule
  }

  private func sourceKey(index: Int, source: AudioSource?) -> String {
    if let id = source?.id, !id.isEmpty {
      return "id:\(id)"
    }
    return "idx:\(index)"
  }

  func needsProactiveRefresh(index: Int, source: AudioSource?) -> TrackSourceRequestReason? {
    guard hasListener, let source, attemptedProactiveKey != sourceKey(index: index, source: source) else {
      return nil
    }
    let trimmed = source.uri?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if trimmed.isEmpty {
      return .missing
    }
    if let expiresAt = source.expiresAt, expiresAt.isFinite {
      if clock() >= expiresAt - Self.expiryLeadMs {
        return .expired
      }
    }
    return nil
  }

  func canRetryError(index: Int, source: AudioSource? = nil) -> Bool {
    hasListener && index >= 0 && attemptedErrorKey != sourceKey(index: index, source: source)
  }

  func request(
    index: Int,
    reason: TrackSourceRequestReason,
    resumeTime: Double,
    wasPlaying: Bool,
    errorCode: PlaybackErrorCode? = nil,
    errorMessage: String? = nil,
    source: AudioSource? = nil
  ) {
    cancel()
    let req = Request(
      requestId: UUID().uuidString,
      index: index,
      reason: reason,
      resumeTime: resumeTime,
      wasPlaying: wasPlaying,
      errorCode: errorCode,
      errorMessage: errorMessage
    )
    pending = req
    let key = sourceKey(index: index, source: source)
    if reason == .error {
      attemptedErrorKey = key
    } else {
      attemptedProactiveKey = key
    }
    onWaiting()
    onRequest(req)
    scheduleTimeout(requestId: req.requestId)
  }

  func resolve(requestId: String, patch: TrackSourcePatch?) {
    guard let req = pending, req.requestId == requestId else { return }
    clearPending()
    guard let patch else {
      onFailed(req)
      return
    }
    if req.reason == .missing && (patch.uri?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true) {
      onFailed(req)
      return
    }
    if let uri = patch.uri, uri.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      onFailed(req)
      return
    }
    onResolved(req, patch)
  }

  func updatePending(index: Int, resumeTime: Double? = nil, wasPlaying: Bool? = nil) {
    guard var current = pending, current.index == index else { return }
    if let resumeTime { current.resumeTime = resumeTime }
    if let wasPlaying { current.wasPlaying = wasPlaying }
    pending = current
  }

  func cancel() {
    clearPending()
  }

  func cancelIfFrom(_ fromIndex: Int) {
    guard let pending, pending.index >= fromIndex else { return }
    cancel()
    resetAttemptState()
  }

  func cancelIfInRange(_ low: Int, _ high: Int) {
    guard let pending, pending.index >= low, pending.index <= high else { return }
    cancel()
    resetAttemptState()
  }

  func resetAttemptState() {
    attemptedProactiveKey = nil
    attemptedErrorKey = nil
  }

  func resetProactiveAttempt(index: Int, source: AudioSource?) {
    if attemptedProactiveKey == sourceKey(index: index, source: source) {
      attemptedProactiveKey = nil
    }
  }

  static func isRetryableHttpStatus(_ statusCode: Int) -> Bool {
    retryableHttpCodes.contains(statusCode)
  }

  static func isAuthOrGoneHttpError(item: AVPlayerItem?, error: NSError?) -> Bool {
    if let status = item?.errorLog()?.events.last?.errorStatusCode,
       isRetryableHttpStatus(status) {
      return true
    }
    var current = error
    var depth = 0
    while let err = current, depth < 16 {
      let isHttpDomain = err.domain == NSURLErrorDomain || err.domain == "HTTP" || err.domain == "NSHTTPURLResponse"
      if isHttpDomain && isRetryableHttpStatus(err.code) {
        return true
      }
      current = err.userInfo[NSUnderlyingErrorKey] as? NSError
      depth += 1
    }
    return false
  }

  private func scheduleTimeout(requestId: String) {
    cancelTimeout = schedule(Self.timeoutSeconds) { [weak self] in
      guard let self, let req = self.pending, req.requestId == requestId else { return }
      self.clearPending()
      self.onFailed(req)
    }
  }

  private func clearPending() {
    cancelTimeout?()
    cancelTimeout = nil
    pending = nil
  }

  private static func defaultScheduler(_ delaySeconds: Double, _ action: @escaping () -> Void) -> () -> Void {
    let workItem = DispatchWorkItem(block: action)
    DispatchQueue.main.asyncAfter(deadline: .now() + delaySeconds, execute: workItem)
    return { workItem.cancel() }
  }
}
