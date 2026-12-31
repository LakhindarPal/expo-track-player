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
      emitEvent: { _ in requestedCount += 1 },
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
      emitEvent: { event in
        if case .autoplayTrackRequested(let id, _) = event {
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

    // Duplicate track id at a different currentIndex triggers a fresh request and invalidates the old one
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 2,
      currentTrack: current,
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    #expect(requestIds.count == 2)

    manager.setAutoplayTrack(requestId: requestIds[0], source: makeTrack("superseded"), player: player)
    #expect(manager.state == .requested)
    #expect(manager.pendingSource == nil)

    manager.setAutoplayTrack(requestId: "stale-id", source: makeTrack("bad"), player: player)
    #expect(manager.state == .requested)
    #expect(manager.pendingSource == nil)

    manager.setAutoplayTrack(requestId: requestIds[1], source: makeTrack("rec"), player: player)
    #expect(manager.state == .preloading)
    #expect(manager.pendingSource?.id == "rec")

    // Bumping queue version re-requests cleanly
    manager.bumpQueueVersion()
    manager.onTrackOrOrderChanged(
      player: player,
      currentIndex: 2,
      currentTrack: current,
      isLastInPlaybackOrder: true,
      loopMode: .autoplay
    )
    #expect(requestIds.count == 3)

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
      emitEvent: { event in
        if case .autoplayTrackRequested(let id, _) = event {
          lastRequestId = id
        }
      },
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
      emitEvent: { event in
        if case .autoplayTrackRequested(let id, _) = event {
          lastRequestId = id
        }
      },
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
      emitEvent: { _ in },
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
      emitEvent: { event in
        switch event {
        case .autoplayTrackRequested(let id, _):
          lastRequestId = id
        case .autoplayTrackChanged(let track):
          emittedTracks.append(track?.id)
        default:
          break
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

  @Test("staged manual next advances to next item, respects paused state, and supports rollback/cancel")
  func stagedManualNextAdvancesAndPlays() {
    final class SpyQueuePlayer: AVQueuePlayer {
      var queuedItems: [AVPlayerItem] = []
      var insertedAfter: [AVPlayerItem?] = []
      var removedItems: [AVPlayerItem] = []
      var advanceCount = 0
      var playCount = 0
      var mockTimeControlStatus: AVPlayer.TimeControlStatus = .playing

      override var currentItem: AVPlayerItem? { queuedItems.first }
      override func items() -> [AVPlayerItem] { queuedItems }
      override func canInsert(_ item: AVPlayerItem, after afterItem: AVPlayerItem?) -> Bool {
        afterItem == nil || queuedItems.contains(afterItem!)
      }
      override func insert(_ item: AVPlayerItem, after afterItem: AVPlayerItem?) {
        insertedAfter.append(afterItem)
        if let afterItem, let idx = queuedItems.firstIndex(of: afterItem) {
          queuedItems.insert(item, at: idx + 1)
        } else {
          queuedItems.append(item)
        }
      }
      override func remove(_ item: AVPlayerItem) {
        removedItems.append(item)
        queuedItems.removeAll { $0 === item }
      }
      override var timeControlStatus: AVPlayer.TimeControlStatus { mockTimeControlStatus }
      override func advanceToNextItem() {
        advanceCount += 1
        if !queuedItems.isEmpty {
          queuedItems.removeFirst()
        }
      }
      override func play() { playCount += 1 }
    }

    var lastRequestId = ""
    let player = SpyQueuePlayer()
    let manager = AutoplayManager(
      emitEvent: { event in
        if case .autoplayTrackRequested(let id, _) = event {
          lastRequestId = id
        }
      },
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
    manager.setAutoplayTrack(requestId: lastRequestId, source: makeTrack("rec-staged"), player: player)
    manager.onProgress(currentTime: 9.0, duration: 10.0, isPlaying: true, player: player)
    #expect(manager.state == .staged)
    #expect(player.queuedItems.count == 1)

    // Seeking back outside rollback window unstages while keeping preload warm
    manager.onProgress(currentTime: 5.0, duration: 10.0, isPlaying: true, player: player)
    #expect(manager.state == .preloading)
    #expect(player.removedItems.count == 1)

    // Re-stage and advance while paused -> advances without calling play()
    manager.onProgress(currentTime: 9.0, duration: 10.0, isPlaying: true, player: player)
    #expect(manager.state == .staged)
    player.mockTimeControlStatus = .paused
    #expect(manager.onManualNext(player: player))
    #expect(player.advanceCount == 1)
    #expect(player.playCount == 0)

    // Cancel while staged removes item and resets state
    manager.onProgress(currentTime: 9.0, duration: 10.0, isPlaying: true, player: player)
    manager.cancel(player: player)
    #expect(manager.state == .inactive)
    #expect(manager.pendingSource == nil)
  }
}
