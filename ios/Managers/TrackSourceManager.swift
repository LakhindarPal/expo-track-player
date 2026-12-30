import AVFoundation
import Foundation

final class TrackSourceManager {
  struct Request {
    let requestId: String
    let index: Int
    let reason: TrackSourceRequestReason
    let resumeTime: Double
    let wasPlaying: Bool
    let errorCode: PlaybackErrorCode?
    let errorMessage: String?
  }

  var hasListener: Bool = false
  private(set) var pending: Request?

  private var attemptedProactiveForIndex: Int?
  private var attemptedErrorForIndex: Int?
  private var timeoutWorkItem: DispatchWorkItem?

  private let onRequest: (Request) -> Void
  private let onWaiting: () -> Void
  private let onResolved: (Request, TrackSourcePatch) -> Void
  private let onFailed: (Request) -> Void
  private let clock: () -> Double

  private static let expiryLeadMs: Double = 10_000
  private static let timeoutSeconds: Double = 10.0
  private static let retryableHttpCodes: Set<Int> = [401, 403, 410]

  init(
    onRequest: @escaping (Request) -> Void,
    onWaiting: @escaping () -> Void,
    onResolved: @escaping (Request, TrackSourcePatch) -> Void,
    onFailed: @escaping (Request) -> Void,
    clock: @escaping () -> Double = { Date().timeIntervalSince1970 * 1000.0 }
  ) {
    self.onRequest = onRequest
    self.onWaiting = onWaiting
    self.onResolved = onResolved
    self.onFailed = onFailed
    self.clock = clock
  }

  func needsProactiveRefresh(index: Int, source: AudioSource?, nowMs: Double? = nil) -> TrackSourceRequestReason? {
    guard hasListener, let source, attemptedProactiveForIndex != index else { return nil }
    let trimmed = source.uri?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if trimmed.isEmpty {
      return .missing
    }
    if let expiresAt = source.expiresAt, expiresAt.isFinite {
      let currentMs = nowMs ?? clock()
      if currentMs >= expiresAt - Self.expiryLeadMs {
        return .expired
      }
    }
    return nil
  }

  func canRetryError(index: Int) -> Bool {
    hasListener && index >= 0 && attemptedErrorForIndex != index
  }

  func request(
    index: Int,
    reason: TrackSourceRequestReason,
    resumeTime: Double,
    wasPlaying: Bool,
    errorCode: PlaybackErrorCode? = nil,
    errorMessage: String? = nil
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
    if reason == .error {
      attemptedErrorForIndex = index
    } else {
      attemptedProactiveForIndex = index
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
    if let uri = patch.uri, uri.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      onFailed(req)
      return
    }
    onResolved(req, patch)
  }

  func cancel() {
    clearPending()
  }

  func resetAttemptState() {
    attemptedProactiveForIndex = nil
    attemptedErrorForIndex = nil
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
    while let err = current {
      if isRetryableHttpStatus(err.code) {
        return true
      }
      current = err.userInfo[NSUnderlyingErrorKey] as? NSError
    }
    return false
  }

  private func scheduleTimeout(requestId: String) {
    let workItem = DispatchWorkItem { [weak self] in
      guard let self, let req = self.pending, req.requestId == requestId else { return }
      self.clearPending()
      self.onFailed(req)
    }
    timeoutWorkItem = workItem
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.timeoutSeconds, execute: workItem)
  }

  private func clearPending() {
    timeoutWorkItem?.cancel()
    timeoutWorkItem = nil
    pending = nil
  }
}
