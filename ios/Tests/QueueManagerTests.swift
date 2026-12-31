import Testing

@testable import ExpoTrackPlayer

private func makeSources(_ ids: [String]) -> [AudioSource] {
  ids.map { id in
    var source = AudioSource()
    source.id = id
    source.uri = "https://example.com/\(id).mp3"
    return source
  }
}

@Suite("QueueManager")
struct QueueManagerTests {
  @Test("handles empty queue safely")
  func emptyQueueSafety() {
    let q = QueueManager()
    #expect(q.isEmpty)
    #expect(q.count == 0)
    #expect(q.getCurrentTrackIndex() == nil)
    #expect(q.getCurrentSource() == nil)
    #expect(!q.isLastInPlaybackOrder())
    #expect(q.getNextQueueIndex() == nil)
    #expect(q.getPreviousQueueIndex() == nil)
    #expect(!q.advanceCursor())
    #expect(!q.advanceCursorPrevious())

    q.reshuffle(order: [0, 1])
    #expect(q.playbackOrder.isEmpty)
    #expect(q.currentTrackIndex == -1)
  }

  @Test("setQueue, shuffle, and navigation respect loop modes")
  func navigationAndShuffle() {
    let q = QueueManager()
    q.setQueue(makeSources(["a", "b", "c"]))
    #expect(q.currentTrackIndex == 0)
    #expect(q.playbackOrder == [0, 1, 2])

    q.reshuffle(order: [2, 0, 1])
    q.skipTo(actualIndex: 2)
    #expect(!q.isLastInPlaybackOrder())
    #expect(q.getPreviousQueueIndex() == nil)
    q.loopMode = .queue
    #expect(q.getPreviousQueueIndex() == 1)

    q.skipTo(actualIndex: 1)
    #expect(q.isLastInPlaybackOrder())
    #expect(q.getNextQueueIndex() == 2)
    q.loopMode = .autoplay
    #expect(q.getNextQueueIndex() == nil)
    q.loopMode = .none
    #expect(q.getNextQueueIndex() == nil)

    q.setShuffle(enabled: false)
    #expect(q.playbackOrder == [0, 1, 2])
    #expect(q.currentTrackIndex == 1)
  }

  @Test("insert clamps bounds and keeps current track when shuffled")
  func insertTracks() {
    let q = QueueManager()
    q.setQueue(makeSources(["a", "b", "c"]))
    q.skipTo(actualIndex: 1) // "b"

    q.insert(sources: makeSources(["start"]), at: -5)
    #expect(q.actualQueue.map { $0.id } == ["start", "a", "b", "c"])
    #expect(q.getCurrentSource()?.id == "b")
    #expect(q.currentTrackIndex == 2)

    q.insert(sources: makeSources(["end"]), at: 99)
    #expect(q.actualQueue.last?.id == "end")

    q.reshuffle(order: [4, 2, 0, 1, 3])
    q.insert(sources: makeSources(["mid"]), at: 1)
    #expect(q.getCurrentSource()?.id == "b")
    #expect(Set(q.playbackOrder).count == 6)
    // "mid" (canonical index 1) must be inserted immediately after "b" (canonical index 3), not before
    let currentCursor = q.playbackOrder.firstIndex(of: q.currentTrackIndex)!
    #expect(q.actualQueue[q.playbackOrder[currentCursor + 1]].id == "mid")
  }

  @Test("remove uses exclusive [from, to) ranges across edge positions")
  func removeRanges() {
    let q = QueueManager()
    q.setQueue(makeSources(["a", "b", "c", "d"]))
    q.skipTo(actualIndex: 2) // "c"

    // Empty / reversed range is a no-op
    q.remove(from: 2, to: 2)
    q.remove(from: 3, to: 1)
    #expect(q.count == 4)

    // Remove before current
    q.remove(from: 0, to: 1)
    #expect(q.getCurrentSource()?.id == "c")
    #expect(q.currentTrackIndex == 1)

    // Remove current mid-queue -> advances to next ("d")
    q.remove(from: 1, to: 2)
    #expect(q.getCurrentSource()?.id == "d")

    // Remove current at tail -> clamps to last remaining ("b")
    q.remove(from: 1, to: 2)
    #expect(q.getCurrentSource()?.id == "b")

    // Remove all remaining
    q.remove(from: 0, to: 10)
    #expect(q.isEmpty)
    #expect(q.currentTrackIndex == -1)
  }

  @Test("replace and move preserve valid order and current track")
  func replaceAndMove() {
    let q = QueueManager()
    q.setQueue(makeSources(["a", "b", "c", "d"]))
    q.reshuffle(order: [2, 0, 3, 1]) // ["c", "a", "d", "b"]
    q.skipTo(actualIndex: 1) // "b"

    q.move(from: 3, to: 0)
    #expect(q.actualQueue.map { $0.id } == ["d", "a", "b", "c"])
    #expect(q.getCurrentSource()?.id == "b")
    #expect(q.playbackOrder.compactMap { q.actualQueue[$0].id } == ["c", "a", "d", "b"])

    q.move(from: 0, to: 2)
    #expect(q.actualQueue.map { $0.id } == ["a", "b", "d", "c"])
    #expect(q.getCurrentSource()?.id == "b")

    q.replace(from: 0, to: 2, with: makeSources(["x", "y", "z"]))
    #expect(q.actualQueue.map { $0.id } == ["x", "y", "z", "d", "c"])
    #expect(Set(q.playbackOrder) == Set(0..<5))

    q.replace(from: 0, to: 5, with: [])
    #expect(q.isEmpty)
    #expect(q.currentTrackIndex == -1)
    #expect(q.playbackOrder.isEmpty)

    // Replacing strictly before currentTrackIndex shifts index by delta
    q.setShuffle(enabled: false)
    q.setQueue(makeSources(["a", "b", "c"]))
    q.skipTo(actualIndex: 2) // "c"
    q.replace(from: 0, to: 1, with: makeSources(["x", "y"]))
    #expect(q.actualQueue.map { $0.id } == ["x", "y", "b", "c"])
    #expect(q.currentTrackIndex == 3)
    #expect(q.getCurrentSource()?.id == "c")

    // Shuffled replace before currentTrackIndex keeps active track and remaps playbackOrder
    q.reshuffle(order: [3, 0, 1, 2])
    q.replace(from: 0, to: 1, with: makeSources(["p", "q"]))
    #expect(q.currentTrackIndex == 4)
    #expect(q.getCurrentSource()?.id == "c")
    #expect(Set(q.playbackOrder).count == 5)

    // Replacing active track while shuffled preserves cursor position
    q.setQueue(makeSources(["a", "b", "c"]))
    q.reshuffle(order: [2, 1, 0]) // ["c", "b", "a"]
    q.skipTo(actualIndex: 1) // "b" (cursor 1)
    q.replace(from: 1, to: 2, with: makeSources(["x", "y"]))
    #expect(q.actualQueue.map { $0.id } == ["a", "x", "y", "c"])
    #expect(q.playbackOrder == [3, 1, 2, 0])
    #expect(q.currentTrackIndex == 1)
    #expect(q.getCurrentSource()?.id == "x")
  }

  @Test("reshuffle falls back cleanly on invalid or duplicate orders")
  func reshuffleFallback() {
    let q = QueueManager()
    q.setQueue(makeSources(["a", "b", "c"]))
    q.skipTo(actualIndex: 1)

    q.reshuffle(order: [0, 0, 1])
    #expect(Set(q.playbackOrder) == Set([0, 1, 2]))
    #expect(q.playbackOrder.first == 1)

    q.reshuffle(order: [0, 1])
    #expect(Set(q.playbackOrder) == Set([0, 1, 2]))
    #expect(q.playbackOrder.first == 1)

    q.reshuffle(order: [-1, -2, -3])
    #expect(Set(q.playbackOrder) == Set([0, 1, 2]))
    #expect(q.playbackOrder.first == 1)

    q.reshuffle(order: [0, 1, 99])
    #expect(Set(q.playbackOrder) == Set([0, 1, 2]))
    #expect(q.playbackOrder.first == 1)

    q.reshuffle(order: [2, 0, 1])
    #expect(q.playbackOrder == [2, 0, 1])
    #expect(q.currentTrackIndex == 1)
    #expect(q.isShuffleEnabled)
  }

  @Test("add and clear manage queue bounds and reset state")
  func addAndClear() {
    let q = QueueManager()
    q.add(sources: makeSources(["a", "b"]))
    #expect(q.count == 2)
    #expect(q.currentTrackIndex == 0)
    #expect(q.playbackOrder == [0, 1])

    q.clear()
    #expect(q.isEmpty)
    #expect(q.currentTrackIndex == -1)
    #expect(q.playbackOrder.isEmpty)
  }

  @Test("setQueue supports explicit startIndex with clamping and shuffle pinning")
  func setQueueStartIndex() {
    let q = QueueManager()
    q.setQueue(makeSources(["a", "b", "c"]), startIndex: 1)
    #expect(q.currentTrackIndex == 1)
    #expect(q.playbackOrder == [0, 1, 2])

    q.setQueue(makeSources(["a", "b", "c"]), startIndex: -5)
    #expect(q.currentTrackIndex == 0)

    q.setQueue(makeSources(["a", "b", "c"]), startIndex: 99)
    #expect(q.currentTrackIndex == 2)

    q.setShuffle(enabled: true)
    q.setQueue(makeSources(["a", "b", "c", "d"]), startIndex: 2)
    #expect(q.currentTrackIndex == 2)
    #expect(q.playbackOrder.first == 2)
    #expect(Set(q.playbackOrder) == Set([0, 1, 2, 3]))

    q.setQueue([], startIndex: 2)
    #expect(q.currentTrackIndex == -1)
    #expect(q.playbackOrder.isEmpty)
  }

  @Test("updateSource updates valid index in place and ignores out-of-bounds indices")
  func updateSourceBounds() {
    let q = QueueManager()
    q.setQueue(makeSources(["a", "b"]))

    var updated = q.actualQueue[1]
    updated.uri = "https://example.com/b-fresh.mp3"
    updated.expiresAt = 55_000
    q.updateSource(at: 1, with: updated)
    #expect(q.actualQueue[1].uri == "https://example.com/b-fresh.mp3")
    #expect(q.actualQueue[1].expiresAt == 55_000)

    q.updateSource(at: -1, with: updated)
    q.updateSource(at: 99, with: updated)
    #expect(q.count == 2)
    #expect(q.actualQueue[0].uri == "https://example.com/a.mp3")
  }

  @Test("AudioSource resolves local/remote URLs and builds compact event dictionary")
  func audioSourceHelpers() {
    var empty = AudioSource()
    empty.uri = ""
    #expect(empty.resolvedURL == nil)

    var local = AudioSource()
    local.uri = "/var/mobile/song.mp3"
    #expect(local.resolvedURL?.isFileURL == true)

    var remote = AudioSource()
    remote.id = "t1"
    remote.uri = "https://example.com/t1.mp3"
    remote.expiresAt = 12_345
    #expect(remote.resolvedURL?.absoluteString == "https://example.com/t1.mp3")

    let dict = remote.toEventDictionary()
    #expect(dict["id"] as? String == "t1")
    #expect(dict["uri"] as? String == "https://example.com/t1.mp3")
    #expect(dict["expiresAt"] as? Double == 12_345)
    #expect(dict["artist"] == nil)
  }
}
