import AVFoundation
import Foundation

final class AutoplayManager {
  enum State {
    case inactive
    case requested
    case preloading
    case staged
    case waitingForNext
    case exhausted
  }

  private(set) var state: State = .inactive
  private var activeRequestId: String?
  private var lastRequestedKey: String?
  private var queueVersion: Int = 0

  private(set) var pendingSource: AudioSource?
  private(set) var stagedItem: AVPlayerItem?
  private var preloadedItem: AVPlayerItem?
  private var preloadTask: Task<Void, Never>?
  private var waitTimeoutWorkItem: DispatchWorkItem?
  private var hasEmittedTrack = false

  private let emitEvent: (String, [String: Any]) -> Void
  private let onPromoteToQueue: (AudioSource, AVPlayerItem, Bool) -> Void
  private let onEmitBufferingForWait: () -> Void
  private let onWaitEndedWithoutTrack: () -> Void

  private static let commitWindowSeconds: Double = 2.0
  private static let rollbackWindowSeconds: Double = 3.0
  private static let nextWaitTimeoutSeconds: Double = 10.0

  init(
    emitEvent: @escaping (String, [String: Any]) -> Void,
    onPromoteToQueue: @escaping (AudioSource, AVPlayerItem, Bool) -> Void,
    onEmitBufferingForWait: @escaping () -> Void,
    onWaitEndedWithoutTrack: @escaping () -> Void
  ) {
    self.emitEvent = emitEvent
    self.onPromoteToQueue = onPromoteToQueue
    self.onEmitBufferingForWait = onEmitBufferingForWait
    self.onWaitEndedWithoutTrack = onWaitEndedWithoutTrack
  }

  func bumpQueueVersion() {
    queueVersion += 1
  }

  func isStagedItem(_ item: AVPlayerItem?) -> Bool {
    guard state == .staged, let stagedItem, let item else { return false }
    return stagedItem === item
  }

  func onTrackOrOrderChanged(
    player: AVQueuePlayer,
    currentIndex: Int,
    currentTrack: AudioSource?,
    isLastInPlaybackOrder: Bool,
    loopMode: LoopMode
  ) {
    guard loopMode == .autoplay, currentIndex >= 0, let currentTrack, isLastInPlaybackOrder else {
      if state != .inactive {
        cancel(player: player)
      }
      return
    }

    let key = "\(currentIndex)#\(currentTrack.id ?? currentTrack.uri ?? "")#\(queueVersion)"
    if key == lastRequestedKey && state != .inactive {
      return
    }

    cancel(player: player)
    lastRequestedKey = key
    let reqId = UUID().uuidString
    activeRequestId = reqId
    state = .requested

    emitEvent("autoplayTrackRequested", [
      "requestId": reqId,
      "currentIndex": currentIndex,
    ])
  }

  func setAutoplayTrack(requestId: String, source: AudioSource?, player: AVQueuePlayer) {
    guard requestId == activeRequestId else { return }

    let wasWaiting = state == .waitingForNext
    clearWaitTimeout()

    guard let source, let item = AudioUtils.createAVPlayerItem(from: source) else {
      clearPreload()
      activeRequestId = nil
      state = wasWaiting ? .inactive : .exhausted
      emitTrackChanged(nil)
      if wasWaiting {
        onWaitEndedWithoutTrack()
      }
      return
    }

    pendingSource = source
    preloadedItem = item

    if wasWaiting {
      promoteImmediately(player: player)
      return
    }

    state = .preloading
    emitTrackChanged(source)
    preloadTask?.cancel()
    let asset = item.asset
    preloadTask = Task {
      _ = try? await asset.load(.isPlayable, .tracks, .duration)
    }
  }

  func onProgress(currentTime: Double, duration: Double, isPlaying: Bool, player: AVQueuePlayer) {
    guard duration.isFinite, duration > 0 else { return }
    let remaining = duration - currentTime

    switch state {
    case .preloading:
      if isPlaying && remaining >= 0 && remaining <= Self.commitWindowSeconds {
        stageInPlayer(player: player)
      }
    case .staged:
      if remaining > Self.rollbackWindowSeconds {
        rollbackStagedItem(player: player)
        state = .preloading
      }
    default:
      break
    }
  }

  func onManualNext(player: AVQueuePlayer) -> Bool {
    switch state {
    case .staged:
      guard let stagedItem, player.items().contains(where: { $0 === stagedItem }) else {
        return false
      }
      player.advanceToNextItem()
      player.play()
      return true

    case .preloading:
      promoteImmediately(player: player)
      return true

    case .requested:
      state = .waitingForNext
      onEmitBufferingForWait()
      scheduleWaitTimeout()
      return true

    case .waitingForNext:
      return true

    default:
      return false
    }
  }

  func onStagedItemTransitioned() {
    guard let source = pendingSource, let item = stagedItem ?? preloadedItem else { return }
    clearWaitTimeout()
    preloadTask?.cancel()
    preloadTask = nil
    pendingSource = nil
    preloadedItem = nil
    stagedItem = nil
    activeRequestId = nil
    lastRequestedKey = nil
    state = .inactive
    emitTrackChanged(nil)
    onPromoteToQueue(source, item, true)
  }

  func onQueueEndedFallback(player: AVQueuePlayer) -> Bool {
    switch state {
    case .preloading:
      promoteImmediately(player: player)
      return true
    case .staged:
      if let stagedItem, player.items().contains(where: { $0 === stagedItem }) {
        player.advanceToNextItem()
        player.play()
        return true
      }
      return false
    default:
      return false
    }
  }

  func cancel(player: AVQueuePlayer) {
    clearWaitTimeout()
    if state == .staged {
      rollbackStagedItem(player: player)
    }
    clearPreload()
    activeRequestId = nil
    lastRequestedKey = nil
    state = .inactive
    emitTrackChanged(nil)
  }

  private func stageInPlayer(player: AVQueuePlayer) {
    guard let item = preloadedItem, stagedItem == nil else { return }
    let afterItem = player.items().last
    guard player.canInsert(item, after: afterItem) else { return }
    player.insert(item, after: afterItem)
    stagedItem = item
    state = .staged
  }

  private func rollbackStagedItem(player: AVQueuePlayer) {
    guard let item = stagedItem else { return }
    stagedItem = nil
    if player.currentItem !== item {
      player.remove(item)
    }
  }

  private func promoteImmediately(player: AVQueuePlayer) {
    guard let source = pendingSource, let item = preloadedItem else { return }
    clearWaitTimeout()
    preloadTask?.cancel()
    preloadTask = nil
    pendingSource = nil
    preloadedItem = nil
    stagedItem = nil
    activeRequestId = nil
    lastRequestedKey = nil
    state = .inactive
    emitTrackChanged(nil)

    onPromoteToQueue(source, item, false)
  }

  private func clearPreload() {
    preloadTask?.cancel()
    preloadTask = nil
    preloadedItem?.asset.cancelLoading()
    preloadedItem = nil
    pendingSource = nil
    stagedItem = nil
  }

  private func scheduleWaitTimeout() {
    clearWaitTimeout()
    let workItem = DispatchWorkItem { [weak self] in
      guard let self, self.state == .waitingForNext else { return }
      self.activeRequestId = nil
      self.state = .inactive
      self.onWaitEndedWithoutTrack()
    }
    waitTimeoutWorkItem = workItem
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.nextWaitTimeoutSeconds, execute: workItem)
  }

  private func clearWaitTimeout() {
    waitTimeoutWorkItem?.cancel()
    waitTimeoutWorkItem = nil
  }

  private func emitTrackChanged(_ source: AudioSource?) {
    if source == nil && !hasEmittedTrack { return }
    hasEmittedTrack = source != nil
    let payload: [String: Any] = ["track": source?.toEventDictionary() ?? NSNull()]
    emitEvent("autoplayTrackChanged", payload)
  }
}
