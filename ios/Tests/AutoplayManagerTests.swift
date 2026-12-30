import AVFoundation
import Testing

@testable import ExpoTrackPlayer

private func makeTrack(_ id: String) -> AudioSource {
  var source = AudioSource()
  source.id = id
  source.uri = "https://example.com/\(id).mp3"
  return source
}

@Suite("AutoplayManager")
struct AutoplayManagerTests {
  @Test("does not request when mode is not autoplay or track is not last")
  func guardsAgainstNonAutoplay() {
    var requestedCount = 0
    let player = AVQueuePlayer()
    let manager = AutoplayManager(
      emitEvent: { _, _ in requestedCount += 1 },
      onPromoteToQueue: { _, _, _ in },
      onEmitBufferingForWait: {},
      onWaitEndedWithoutTrack: {}
    )

    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("1"),
      isLastInPlaybackOrder: true,
      loopMode: .queue
    )
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: -1,
      currentTrack: nil,
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("1"),
      isLastInPlaybackOrder: false,
      loopMode: .autoplay
    )

    #expect(requestedCount == 0)
    #expect(manager.state == .inactive)
  }

  @Test("deduplicates requests and ignores stale requestId")
  func deduplicatesAndRejectsStale() {
    var requestIds: [String] = []
    let player = AVQueuePlayer()
    let manager = AutoplayManager(
      emitEvent: { name, payload in
        if name == "autoplayTrackRequested", let id = payload["requestId"] as? String {
          requestIds.append(id)
        }
      },
      onPromoteToQueue: { _, _, _ in },
      onEmitBufferingForWait: {},
      onWaitEndedWithoutTrack: {}
    )

    let current = makeTrack("last")
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 1,
      currentTrack: current,
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 1,
      currentTrack: current,
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    #expect(requestIds.count == 1)

    // Duplicate track id at a different currentIndex triggers a fresh request
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 2,
      currentTrack: current,
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    #expect(requestIds.count == 2)

    manager.setAutoplayTrack(requestId: "stale-id", source: makeTrack("bad"), player: player)
    #expect(manager.state == .requested)
    #expect(manager.pendingSource == nil)

    manager.setAutoplayTrack(requestId: requestIds[1], source: makeTrack("rec"), player: player)
    #expect(manager.state == .preloading)
    #expect(manager.pendingSource?.id == "rec")

    manager.cancel(player: player)
    #expect(manager.state == .inactive)
    #expect(manager.pendingSource == nil)
  }

  @Test("declining with nil exhausts when idle and ends when waiting for next")
  func declineBehavior() {
    var lastRequestId = ""
    var bufferingCount = 0
    var endedCount = 0
    let player = AVQueuePlayer()
    let manager = AutoplayManager(
      emitEvent: { _, payload in lastRequestId = (payload["requestId"] as? String) ?? "" },
      onPromoteToQueue: { _, _, _ in },
      onEmitBufferingForWait: { bufferingCount += 1 },
      onWaitEndedWithoutTrack: { endedCount += 1 }
    )

    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("only"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    manager.setAutoplayTrack(requestId: lastRequestId, source: nil, player: player)
    #expect(manager.state == .exhausted)
    #expect(endedCount == 0)
    #expect(!manager.onQueueEndedFallback(player: player))

    manager.bumpQueueVersion()
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("only"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    #expect(manager.onManualNext(player: player))
    #expect(manager.state == .waitingForNext)
    #expect(bufferingCount == 1)
    #expect(manager.onManualNext(player: player))
    #expect(bufferingCount == 1)

    manager.setAutoplayTrack(requestId: lastRequestId, source: nil, player: player)
    #expect(manager.state == .inactive)
    #expect(endedCount == 1)
  }

  @Test("manual next and queue ended promote when preloading")
  func promoteFromPreloading() {
    var lastRequestId = ""
    var promotedIds: [String] = []
    let player = AVQueuePlayer()
    let manager = AutoplayManager(
      emitEvent: { _, payload in lastRequestId = (payload["requestId"] as? String) ?? "" },
      onPromoteToQueue: { source, _, alreadyStaged in
        if !alreadyStaged, let id = source.id {
          promotedIds.append(id)
        }
      },
      onEmitBufferingForWait: {},
      onWaitEndedWithoutTrack: {}
    )

    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("1"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    manager.setAutoplayTrack(requestId: lastRequestId, source: makeTrack("rec1"), player: player)
    #expect(manager.onManualNext(player: player))
    #expect(promotedIds == ["rec1"])
    #expect(manager.state == .inactive)

    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 1,
      currentTrack: makeTrack("rec1"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    manager.setAutoplayTrack(requestId: lastRequestId, source: makeTrack("rec2"), player: player)
    #expect(manager.onQueueEndedFallback(player: player))
    #expect(promotedIds == ["rec1", "rec2"])
  }

  @Test("switching away from autoplay cancels active request")
  func cancelOnModeChange() {
    let player = AVQueuePlayer()
    let manager = AutoplayManager(
      emitEvent: { _, _ in },
      onPromoteToQueue: { _, _, _ in },
      onEmitBufferingForWait: {},
      onWaitEndedWithoutTrack: {}
    )

    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("1"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    #expect(manager.state == .requested)

    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("1"),
      isLastInPlaybackOrder: true,
      loopMode: .none
    )
    #expect(manager.state == .inactive)
  }

  @Test("emits autoplayTrackChanged on preload and clears on cancel or promote")
  func emitsAutoplayTrackChanged() {
    var lastRequestId = ""
    var emittedTracks: [String?] = []
    let player = AVQueuePlayer()
    let manager = AutoplayManager(
      emitEvent: { name, payload in
        if name == "autoplayTrackRequested", let id = payload["requestId"] as? String {
          lastRequestId = id
        } else if name == "autoplayTrackChanged" {
          if let dict = payload["track"] as? [String: Any] {
            emittedTracks.append(dict["id"] as? String)
          } else {
            emittedTracks.append(nil)
          }
        }
      },
      onPromoteToQueue: { _, _, _ in },
      onEmitBufferingForWait: {},
      onWaitEndedWithoutTrack: {}
    )

    manager.cancel(player: player)
    #expect(emittedTracks.isEmpty)

    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("1"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    manager.setAutoplayTrack(requestId: lastRequestId, source: makeTrack("rec1"), player: player)
    manager.cancel(player: player)
    #expect(emittedTracks == ["rec1", nil])

    // Immediate promotion while waiting must not flash the track
    manager.bumpQueueVersion()
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 0,
      currentTrack: makeTrack("1"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    #expect(manager.onManualNext(player: player))
    manager.setAutoplayTrack(requestId: lastRequestId, source: makeTrack("instant"), player: player)
    #expect(emittedTracks == ["rec1", nil])

    // Promotion from preloading emits track then nil
    manager.bumpQueueVersion()
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 1,
      currentTrack: makeTrack("instant"),
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    manager.setAutoplayTrack(requestId: lastRequestId, source: makeTrack("rec2"), player: player)
    #expect(manager.onManualNext(player: player))
    #expect(emittedTracks == ["rec1", nil, "rec2", nil])
  }
}
