class QueueManager {
  private(set) var actualQueue: [AudioSource] = []
  private(set) var playbackOrder: [Int] = []

  /// Index inside `actualQueue` (canonical logical queue index).
  private(set) var currentTrackIndex: Int = -1

  var isShuffleEnabled = false
  var loopMode: LoopMode = .none

  init() {}

  private var orderCursor: Int? {
    guard currentTrackIndex >= 0 else { return nil }
    return playbackOrder.firstIndex(of: currentTrackIndex)
  }

  var isEmpty: Bool { actualQueue.isEmpty }
  var count: Int { actualQueue.count }

  func getCurrentTrackIndex() -> Int? {
    guard actualQueue.indices.contains(currentTrackIndex) else { return nil }
    return currentTrackIndex
  }

  func getCurrentSource() -> AudioSource? {
    guard let idx = getCurrentTrackIndex() else { return nil }
    return actualQueue[idx]
  }

  func isLastInPlaybackOrder() -> Bool {
    guard !playbackOrder.isEmpty, let cursor = orderCursor else { return false }
    return cursor == playbackOrder.count - 1
  }

  func setQueue(_ sources: [AudioSource], startIndex: Int? = nil) {
    actualQueue = sources
    guard !sources.isEmpty else {
      playbackOrder.removeAll()
      currentTrackIndex = -1
      return
    }
    if let startIndex {
      let clamped = max(0, min(startIndex, sources.count - 1))
      currentTrackIndex = clamped
      if isShuffleEnabled {
        var remaining = Array(0..<sources.count)
        remaining.removeAll { $0 == clamped }
        remaining.shuffle()
        playbackOrder = [clamped] + remaining
      } else {
        playbackOrder = Array(0..<sources.count)
      }
      return
    }
    playbackOrder = Array(0..<sources.count)
    if isShuffleEnabled {
      playbackOrder.shuffle()
      currentTrackIndex = playbackOrder[0]
    } else {
      currentTrackIndex = 0
    }
  }

  func setShuffle(enabled: Bool) {
    if isShuffleEnabled == enabled { return }
    isShuffleEnabled = enabled

    if actualQueue.isEmpty {
      playbackOrder.removeAll()
      currentTrackIndex = -1
      return
    }

    let current = actualQueue.indices.contains(currentTrackIndex) ? currentTrackIndex : 0
    if enabled {
      var remaining = Array(0..<actualQueue.count)
      remaining.removeAll { $0 == current }
      remaining.shuffle()
      playbackOrder = [current] + remaining
    } else {
      playbackOrder = Array(0..<actualQueue.count)
    }
    currentTrackIndex = current
  }

  func reshuffle(order: [Int]?) {
    if actualQueue.isEmpty {
      playbackOrder.removeAll()
      currentTrackIndex = -1
      return
    }

    let current = actualQueue.indices.contains(currentTrackIndex) ? currentTrackIndex : 0
    if let order {
      var seen = Set<Int>()
      var uniqueOrder: [Int] = []
      uniqueOrder.reserveCapacity(order.count)
      var allValid = order.count == actualQueue.count
      if allValid {
        for value in order {
          guard actualQueue.indices.contains(value), seen.insert(value).inserted else {
            allValid = false
            break
          }
          uniqueOrder.append(value)
        }
      }
      if allValid {
        playbackOrder = uniqueOrder
        currentTrackIndex = current
        isShuffleEnabled = true
        return
      }
    }

    var remaining = Array(0..<actualQueue.count)
    remaining.removeAll { $0 == current }
    remaining.shuffle()
    playbackOrder = [current] + remaining
    currentTrackIndex = current
    isShuffleEnabled = true
  }

  func getNextQueueIndex() -> Int? {
    guard !actualQueue.isEmpty, let cursor = orderCursor else { return nil }
    let nextCursor = cursor + 1
    if nextCursor < playbackOrder.count {
      return playbackOrder[nextCursor]
    }
    if loopMode == .queue {
      return playbackOrder.first
    }
    return nil
  }

  @discardableResult
  func advanceCursor() -> Bool {
    guard let nextIdx = getNextQueueIndex() else { return false }
    currentTrackIndex = nextIdx
    return true
  }

  func getPreviousQueueIndex() -> Int? {
    guard !actualQueue.isEmpty, let cursor = orderCursor else { return nil }
    let prevCursor = cursor - 1
    if prevCursor >= 0 {
      return playbackOrder[prevCursor]
    }
    if loopMode == .queue {
      return playbackOrder.last
    }
    return nil
  }

  @discardableResult
  func advanceCursorPrevious() -> Bool {
    guard let prevIdx = getPreviousQueueIndex() else { return false }
    currentTrackIndex = prevIdx
    return true
  }

  func add(sources: [AudioSource]) {
    guard !sources.isEmpty else { return }
    let startIndex = actualQueue.count
    actualQueue.append(contentsOf: sources)
    let newIndices = Array(startIndex..<actualQueue.count)
    playbackOrder.append(contentsOf: newIndices)
    if currentTrackIndex < 0 {
      currentTrackIndex = 0
    }
  }

  func insert(sources: [AudioSource], at index: Int) {
    guard !sources.isEmpty else { return }
    let insertAt = max(0, min(index, actualQueue.count))
    // Capture cursor before shifting playbackOrder indices.
    let insertCursor = min((orderCursor ?? -1) + 1, playbackOrder.count)
    actualQueue.insert(contentsOf: sources, at: insertAt)

    for i in 0..<playbackOrder.count where playbackOrder[i] >= insertAt {
      playbackOrder[i] += sources.count
    }

    let insertedIndices = Array(insertAt..<(insertAt + sources.count))
    if isShuffleEnabled {
      playbackOrder.insert(contentsOf: insertedIndices, at: insertCursor)
    } else {
      playbackOrder = Array(0..<actualQueue.count)
    }

    if currentTrackIndex < 0 {
      currentTrackIndex = 0
    } else if insertAt <= currentTrackIndex {
      currentTrackIndex += sources.count
    }
  }

  func remove(from fromIndex: Int, to toIndex: Int) {
    let safeFrom = max(0, min(fromIndex, actualQueue.count))
    let safeTo = max(safeFrom, min(toIndex, actualQueue.count))
    let removeCount = safeTo - safeFrom
    guard removeCount > 0 else { return }

    let previousCursor = orderCursor ?? 0
    let removedCurrent = currentTrackIndex >= safeFrom && currentTrackIndex < safeTo

    actualQueue.removeSubrange(safeFrom..<safeTo)

    if !isShuffleEnabled {
      playbackOrder = Array(0..<actualQueue.count)
    } else {
      playbackOrder = playbackOrder.compactMap { idx in
        if idx >= safeFrom && idx < safeTo { return nil }
        return idx >= safeTo ? idx - removeCount : idx
      }
    }

    if actualQueue.isEmpty {
      currentTrackIndex = -1
    } else if removedCurrent {
      let clampedCursor = min(previousCursor, playbackOrder.count - 1)
      currentTrackIndex = playbackOrder[clampedCursor]
    } else if currentTrackIndex >= safeTo {
      currentTrackIndex -= removeCount
    }
  }

  func replace(from fromIndex: Int, to toIndex: Int, with sources: [AudioSource]) {
    let safeFrom = max(0, min(fromIndex, actualQueue.count))
    let safeTo = max(safeFrom, min(toIndex, actualQueue.count))
    let removeCount = safeTo - safeFrom
    let delta = sources.count - removeCount
    let previousCursor = orderCursor ?? 0
    let replacedCurrent = currentTrackIndex >= safeFrom && currentTrackIndex < safeTo

    actualQueue.replaceSubrange(safeFrom..<safeTo, with: sources)

    if actualQueue.isEmpty {
      playbackOrder.removeAll()
      currentTrackIndex = -1
      return
    }

    if !isShuffleEnabled {
      playbackOrder = Array(0..<actualQueue.count)
      if currentTrackIndex < 0 {
        currentTrackIndex = 0
      } else if replacedCurrent {
        currentTrackIndex = max(0, min(safeFrom, actualQueue.count - 1))
      } else if currentTrackIndex >= safeTo {
        currentTrackIndex += delta
      }
    } else {
      var updatedOrder = playbackOrder.compactMap { idx -> Int? in
        if idx >= safeFrom && idx < safeTo { return nil }
        return idx >= safeTo ? idx + delta : idx
      }
      let newIndices = Array(safeFrom..<(safeFrom + sources.count))
      if !newIndices.isEmpty {
        let insertCursor = min(replacedCurrent ? previousCursor : previousCursor + 1, updatedOrder.count)
        updatedOrder.insert(contentsOf: newIndices, at: insertCursor)
      }
      playbackOrder = updatedOrder

      if currentTrackIndex < 0 {
        currentTrackIndex = playbackOrder[0]
      } else if replacedCurrent {
        currentTrackIndex = playbackOrder[min(previousCursor, playbackOrder.count - 1)]
      } else if currentTrackIndex >= safeTo {
        currentTrackIndex += delta
      }
    }
  }

  func move(from fromIndex: Int, to toIndex: Int) {
    guard actualQueue.indices.contains(fromIndex) else { return }
    let clampedTo = max(0, min(toIndex, actualQueue.count - 1))
    guard fromIndex != clampedTo else { return }

    let item = actualQueue.remove(at: fromIndex)
    actualQueue.insert(item, at: clampedTo)

    func remap(_ idx: Int) -> Int {
      if idx == fromIndex { return clampedTo }
      if fromIndex < clampedTo {
        if idx > fromIndex && idx <= clampedTo { return idx - 1 }
      } else {
        if idx >= clampedTo && idx < fromIndex { return idx + 1 }
      }
      return idx
    }

    currentTrackIndex = remap(currentTrackIndex)
    if isShuffleEnabled {
      playbackOrder = playbackOrder.map(remap)
    } else {
      playbackOrder = Array(0..<actualQueue.count)
    }
  }

  func clear() {
    actualQueue.removeAll()
    playbackOrder.removeAll()
    currentTrackIndex = -1
  }

  func skipTo(actualIndex: Int) {
    guard actualQueue.indices.contains(actualIndex) else { return }
    currentTrackIndex = actualIndex
  }

  func updateSource(at index: Int, with source: AudioSource) {
    guard actualQueue.indices.contains(index) else { return }
    actualQueue[index] = source
  }
}
