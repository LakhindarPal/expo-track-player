import Foundation
import Testing

@testable import ExpoTrackPlayer

private func makeSource(id: String = "t1", uri: String? = "https://example.com/1.mp3", expiresAt: Double? = nil) -> AudioSource {
  var source = AudioSource()
  source.id = id
  source.uri = uri
  source.expiresAt = expiresAt
  return source
}

@Suite("TrackSourceManager")
struct TrackSourceManagerTests {
  @Test("returns nil for normal tracks and skips when no listener is attached")
  func proactiveRefreshGuards() {
    let manager = TrackSourceManager(
      onRequest: { _ in },
      onWaiting: {},
      onResolved: { _, _ in },
      onFailed: { _ in },
      clock: { 10_000 }
    )
    manager.hasListener = true

    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource()) == nil)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: 25_000)) == nil)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(uri: "  ")) == .missing)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: 19_000)) == .expired)

    manager.hasListener = false
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(uri: "")) == nil)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: 1_000)) == nil)
    #expect(!manager.canRetryError(index: 0))
  }

  @Test("recognizes only HTTP 401, 403, and 410 as retryable")
  func retryableHttpStatuses() {
    #expect(TrackSourceManager.isRetryableHttpStatus(401))
    #expect(TrackSourceManager.isRetryableHttpStatus(403))
    #expect(TrackSourceManager.isRetryableHttpStatus(410))
    #expect(!TrackSourceManager.isRetryableHttpStatus(404))
    #expect(!TrackSourceManager.isRetryableHttpStatus(500))
  }

  @Test("enforces single retry per load keyed by id, supports updatePending/resetProactiveAttempt, and times out cleanly")
  func lifecycleTimeoutAndStaleGuards() {
    var requests: [TrackSourceManager.Request] = []
    var resolved: [(TrackSourceManager.Request, TrackSourcePatch)] = []
    var failed: [TrackSourceManager.Request] = []
    var waitingCount = 0
    var scheduledTimeout: (() -> Void)?
    var lastDelay: Double?

    let manager = TrackSourceManager(
      onRequest: { requests.append($0) },
      onWaiting: { waitingCount += 1 },
      onResolved: { req, patch in resolved.append((req, patch)) },
      onFailed: { failed.append($0) },
      clock: { 10_000 },
      schedule: { delay, action in
        lastDelay = delay
        scheduledTimeout = action
        return {}
      }
    )
    manager.hasListener = true

    let songA = makeSource(id: "song-a", uri: "https://example.com/a.mp3")
    let songB = makeSource(id: "song-b", uri: "https://example.com/b.mp3")
    manager.request(
      index: 0,
      reason: .error,
      resumeTime: 30,
      wasPlaying: true,
      errorCode: .network,
      errorMessage: "HTTP 403",
      source: songA
    )
    #expect(waitingCount == 1)
    #expect(lastDelay == TrackSourceManager.timeoutSeconds)
    #expect(!manager.canRetryError(index: 2, source: songA))
    #expect(manager.canRetryError(index: 0, source: songB))

    // updatePending mutates active request matching index
    manager.updatePending(index: 0, resumeTime: 45, wasPlaying: false)
    manager.updatePending(index: 99, resumeTime: 999, wasPlaying: true)

    manager.resolve(requestId: "stale-id", patch: TrackSourcePatch())
    #expect(resolved.isEmpty)

    var fresh = TrackSourcePatch()
    fresh.uri = "https://example.com/fresh.mp3"
    manager.resolve(requestId: requests[0].requestId, patch: fresh)
    #expect(resolved.count == 1)
    #expect(resolved[0].0.resumeTime == 45)
    #expect(resolved[0].0.wasPlaying == false)
    #expect(resolved[0].1.uri == "https://example.com/fresh.mp3")

    manager.resetAttemptState()
    #expect(manager.canRetryError(index: 0, source: songA))

    // resetProactiveAttempt re-enables proactive refresh for that track id
    let expiring = makeSource(id: "exp", uri: "https://example.com/exp.mp3", expiresAt: 1_000)
    manager.request(index: 0, reason: .expired, resumeTime: 0, wasPlaying: true, source: expiring)
    #expect(manager.needsProactiveRefresh(index: 0, source: expiring) == nil)
    manager.resetProactiveAttempt(index: 0, source: expiring)
    #expect(manager.needsProactiveRefresh(index: 0, source: expiring) == .expired)

    // Safety timeout fires onFailed and ignores late resolve
    let timedOutId = requests.last!.requestId
    scheduledTimeout?()
    #expect(failed.count == 1)
    #expect(failed[0].requestId == timedOutId)
    #expect(failed[0].reason == .expired)
    manager.resolve(requestId: timedOutId, patch: fresh)
    #expect(resolved.count == 1)

    manager.resetAttemptState()
    manager.request(index: 0, reason: .missing, resumeTime: 0, wasPlaying: true)
    manager.resolve(requestId: requests.last!.requestId, patch: nil)
    #expect(failed.count == 2)

    manager.resetAttemptState()
    manager.request(index: 0, reason: .missing, resumeTime: 0, wasPlaying: true)
    var blank = TrackSourcePatch()
    blank.uri = "   "
    manager.resolve(requestId: requests.last!.requestId, patch: blank)
    #expect(failed.count == 3)
  }

  @Test("handles expiry boundary, non-finite values, proactive loop guard, and cancel")
  func boundariesAndCancel() {
    var requests: [TrackSourceManager.Request] = []
    var resolvedCount = 0
    let manager = TrackSourceManager(
      onRequest: { requests.append($0) },
      onWaiting: {},
      onResolved: { _, _ in resolvedCount += 1 },
      onFailed: { _ in },
      clock: { 10_000 }
    )
    manager.hasListener = true

    #expect(manager.needsProactiveRefresh(index: 0, source: nil) == nil)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: 20_000)) == .expired)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: 20_001)) == nil)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: .nan)) == nil)
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: .infinity)) == nil)

    manager.request(
      index: 0,
      reason: .expired,
      resumeTime: 0,
      wasPlaying: false,
      source: makeSource(expiresAt: 1_000)
    )
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: 1_000)) == nil)

    let firstId = requests[0].requestId
    manager.cancel()
    #expect(manager.pending == nil)
    var late = TrackSourcePatch()
    late.uri = "https://example.com/late.mp3"
    manager.resolve(requestId: firstId, patch: late)
    #expect(resolvedCount == 0)

    manager.resetAttemptState()
    #expect(manager.needsProactiveRefresh(index: 0, source: makeSource(expiresAt: 1_000)) == .expired)
  }

  @Test("supersedes older request, ignores duplicate resolve, and walks NSUnderlyingErrorKey")
  func supersedeAndNestedErrors() {
    var requests: [TrackSourceManager.Request] = []
    var resolved: [(TrackSourceManager.Request, TrackSourcePatch)] = []
    let manager = TrackSourceManager(
      onRequest: { requests.append($0) },
      onWaiting: {},
      onResolved: { req, patch in resolved.append((req, patch)) },
      onFailed: { _ in },
      clock: { 10_000 }
    )
    manager.hasListener = true

    manager.request(index: 0, reason: .missing, resumeTime: 0, wasPlaying: true)
    let firstId = requests[0].requestId
    manager.request(index: 1, reason: .expired, resumeTime: 12, wasPlaying: false)
    let secondId = requests[1].requestId

    var fresh = TrackSourcePatch()
    fresh.uri = "https://example.com/fresh.mp3"
    fresh.headers = ["Authorization": "Bearer token"]
    fresh.mimeType = "audio/mpeg"

    manager.resolve(requestId: firstId, patch: fresh)
    #expect(resolved.isEmpty)

    manager.resolve(requestId: secondId, patch: fresh)
    manager.resolve(requestId: secondId, patch: fresh)
    #expect(resolved.count == 1)
    #expect(resolved[0].0.wasPlaying == false)
    #expect(resolved[0].1.headers?["Authorization"] == "Bearer token")

    let underlying403 = NSError(domain: "HTTP", code: 403, userInfo: nil)
    let outer = NSError(domain: "Player", code: -1, userInfo: [NSUnderlyingErrorKey: underlying403])
    #expect(TrackSourceManager.isAuthOrGoneHttpError(item: nil, error: outer))

    let nonHttpDomain = NSError(domain: "CustomDomain", code: 403, userInfo: nil)
    #expect(!TrackSourceManager.isAuthOrGoneHttpError(item: nil, error: nonHttpDomain))

    let nonRetryable = NSError(domain: "HTTP", code: 404, userInfo: nil)
    #expect(!TrackSourceManager.isAuthOrGoneHttpError(item: nil, error: nonRetryable))
    #expect(!TrackSourceManager.isAuthOrGoneHttpError(item: nil, error: nil))

    let urlDomain403 = NSError(domain: NSURLErrorDomain, code: 403, userInfo: nil)
    #expect(TrackSourceManager.isAuthOrGoneHttpError(item: nil, error: urlDomain403))

    let httpResp410 = NSError(domain: "NSHTTPURLResponse", code: 410, userInfo: nil)
    #expect(TrackSourceManager.isAuthOrGoneHttpError(item: nil, error: httpResp410))
  }

  @Test("cancelIfFrom and cancelIfInRange only cancel matching pending requests")
  func cancelHelpers() {
    let manager = TrackSourceManager(
      onRequest: { _ in },
      onWaiting: {},
      onResolved: { _, _ in },
      onFailed: { _ in },
      clock: { 10_000 },
      schedule: { _, _ in {} }
    )
    manager.hasListener = true
    let track = makeSource(id: "p", uri: "https://example.com/p.mp3", expiresAt: 1_000)

    manager.request(index: 2, reason: .expired, resumeTime: 0, wasPlaying: true, source: track)
    manager.cancelIfFrom(3)
    #expect(manager.pending?.index == 2)
    manager.cancelIfInRange(0, 1)
    #expect(manager.pending?.index == 2)
    manager.cancelIfInRange(1, 2)
    #expect(manager.pending == nil)
    #expect(manager.needsProactiveRefresh(index: 2, source: track) == .expired)

    manager.request(index: 2, reason: .expired, resumeTime: 0, wasPlaying: true, source: track)
    manager.cancelIfFrom(2)
    #expect(manager.pending == nil)
  }
}
