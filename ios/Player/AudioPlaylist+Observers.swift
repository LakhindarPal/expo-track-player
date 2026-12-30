import AVFoundation
import Combine
import Foundation

extension AudioPlaylist: AVPlayerItemMetadataOutputPushDelegate {
  func syncPlayer(startingAt index: Int, autoplay: Bool, skipProactiveRefresh: Bool = false) {
    guard queueManager.actualQueue.indices.contains(index) else {
      player.removeAllItems()
      return
    }
    itemGeneration += 1
    icyMetadataManager.reset()
    player.removeAllItems()
    playerItemsByIndex.removeAll()

    let source = queueManager.actualQueue[index]
    if !skipProactiveRefresh,
       requestProactiveRefreshIfNeeded(index: index, resumeTime: 0, wasPlaying: autoplay) {
      return
    }

    guard let currentItem = AudioUtils.createAVPlayerItem(from: source) else {
      emitError(code: "decoding", message: "Invalid track URI", trackIndex: index)
      return
    }
    playerItemsByIndex[index] = currentItem
    player.insert(currentItem, after: nil)
    attachMetadataOutput(to: currentItem)
    attachEndObservers(to: currentItem)
    ensureNextItemEnqueued()

    if autoplay {
      player.playImmediately(atRate: currentRate)
    }
  }

  func ensureNextItemEnqueued() {
    guard queueManager.loopMode != .track, let current = player.currentItem else { return }
    for item in player.items() where item !== current && !autoplayManager.isStagedItem(item) {
      player.remove(item)
    }
    guard let nextIdx = queueManager.getNextQueueIndex(),
          queueManager.actualQueue.indices.contains(nextIdx),
          let nextItem = AudioUtils.createAVPlayerItem(from: queueManager.actualQueue[nextIdx]),
          player.canInsert(nextItem, after: current) else {
      return
    }
    player.insert(nextItem, after: current)
    playerItemsByIndex[nextIdx] = nextItem
  }

  func evaluateAutoplay() {
    autoplayManager.onTrackOrOrderChanged(
      player: player,
      currentIndex: queueManager.currentTrackIndex,
      currentTrack: queueManager.getCurrentSource(),
      isLastInPlaybackOrder: queueManager.isLastInPlaybackOrder(),
      loopMode: queueManager.loopMode
    )
  }

  func handleAutoplayPromotion(source: AudioSource, item: AVPlayerItem, alreadyStaged: Bool) {
    queueManager.add(sources: [source])
    let newIndex = queueManager.count - 1
    queueManager.skipTo(actualIndex: newIndex)
    playerItemsByIndex[newIndex] = item
    autoplayManager.bumpQueueVersion()
    emitQueueChanged(reason: "autoplay")

    if alreadyStaged {
      icyMetadataManager.reset()
      attachMetadataOutput(to: item)
      attachEndObservers(to: item)
      emitTrackChanged(newIndex, reason: "autoplay")
      evaluateAutoplay()
      return
    }

    pendingAutoplayTransitionIndex = newIndex
    itemGeneration += 1
    player.removeAllItems()
    if player.canInsert(item, after: nil) { player.insert(item, after: nil) }
    attachMetadataOutput(to: item)
    attachEndObservers(to: item)
    player.playImmediately(atRate: currentRate)
    emitTrackChanged(newIndex, reason: "autoplay")
    pendingAutoplayTransitionIndex = nil
    evaluateAutoplay()
  }

  func finishQueueEnded() {
    isEnded = true
    emitIsPlayingIfChanged(false)
    emitEvent("playbackEnded", ["track": queueManager.currentTrackIndex])
    emitPlaybackState("ended")
  }

  func observePlayer() {
    player.publisher(for: \.currentItem)
      .receive(on: DispatchQueue.main)
      .sink { [weak self] newItem in
        guard let self else { return }
        if self.autoplayManager.isStagedItem(newItem) {
          self.autoplayManager.onStagedItemTransitioned()
          return
        }
        guard let newItem else { return }
        self.attachMetadataOutput(to: newItem)
        self.attachEndObservers(to: newItem)

        if let match = self.playerItemsByIndex.first(where: { $0.value === newItem }),
           match.key != self.queueManager.currentTrackIndex {
          self.trackSourceManager.resetAttemptState()
          self.queueManager.skipTo(actualIndex: match.key)
          self.icyMetadataManager.reset()
          let reason = self.pendingAutoplayTransitionIndex == match.key ? "autoplay" : "completed"
          self.pendingAutoplayTransitionIndex = nil
          self.emitTrackChanged(match.key, reason: reason)
          self.ensureNextItemEnqueued()
          self.evaluateAutoplay()
        }
      }
      .store(in: &cancellables)

    player.publisher(for: \.timeControlStatus)
      .receive(on: DispatchQueue.main)
      .sink { [weak self] status in
        guard let self else { return }
        switch status {
        case .playing:
          self.hasError = false
          self.isEnded = false
          self.emitIsPlayingIfChanged(true)
          self.emitPlaybackState("ready")
          self.evaluateAutoplay()
        case .waitingToPlayAtSpecifiedRate:
          self.emitPlaybackState("buffering")
        case .paused:
          self.emitIsPlayingIfChanged(false)
          let nextState = self.hasError ? "error" : (self.isEnded ? "ended" : (self.player.currentItem != nil ? "ready" : "idle"))
          self.emitPlaybackState(nextState)
        @unknown default:
          break
        }
        if self.isActiveForLockScreen {
          MediaController.shared.updateNowPlayingInfo(for: self)
        }
      }
      .store(in: &cancellables)
  }

  func registerTimeObserver() {
    let interval = CMTime(seconds: updateIntervalSeconds, preferredTimescale: 1000)
    timeObserverToken = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in
      guard let self, self.isPlaying else { return }
      self.emitProgress()
      if self.queueManager.loopMode == .autoplay && !self.sleepTimerManager.shouldPauseAtEnd {
        self.autoplayManager.onProgress(currentTime: self.currentTime, duration: self.duration, isPlaying: true, player: self.player)
      }
    }
  }

  func attachMetadataOutput(to item: AVPlayerItem) {
    if observedMetadataItem === item && currentMetadataOutput != nil {
      return
    }
    if let existing = currentMetadataOutput {
      observedMetadataItem?.remove(existing)
    }
    let output = AVPlayerItemMetadataOutput(identifiers: nil)
    output.setDelegate(self, queue: .main)
    item.add(output)
    currentMetadataOutput = output
    observedMetadataItem = item
  }

  func attachEndObservers(to item: AVPlayerItem) {
    let itemId = ObjectIdentifier(item)
    guard observedItemId != itemId else { return }
    detachEndObservers()
    observedItemId = itemId

    let gen = itemGeneration
    endTimeObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
      guard let self, self.itemGeneration == gen else { return }
      self.handleItemDidPlayToEnd()
    }
    failedEndObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self] notification in
      guard let self, self.itemGeneration == gen else { return }
      let nsError = notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? NSError
      self.handleItemFailure(item: item, error: nsError)
    }
    itemStatusCancellable = item.publisher(for: \.status)
      .receive(on: DispatchQueue.main)
      .sink { [weak self, weak item] status in
        guard let self, let item, self.itemGeneration == gen, status == .failed else { return }
        self.handleItemFailure(item: item, error: item.error as NSError?)
      }
  }

  func requestProactiveRefreshIfNeeded(index: Int, resumeTime: Double, wasPlaying: Bool) -> Bool {
    guard queueManager.actualQueue.indices.contains(index),
          let refreshReason = trackSourceManager.needsProactiveRefresh(index: index, source: queueManager.actualQueue[index]) else {
      return false
    }
    player.pause()
    trackSourceManager.request(index: index, reason: refreshReason, resumeTime: resumeTime, wasPlaying: wasPlaying)
    return true
  }

  private func handleItemFailure(item: AVPlayerItem, error: NSError?) {
    let idx = queueManager.currentTrackIndex
    let code = Self.classifyError(error)
    let message = error?.localizedDescription ?? "Playback failed"
    if TrackSourceManager.isAuthOrGoneHttpError(item: item, error: error),
       trackSourceManager.canRetryError(index: idx) {
      let shouldResume = isPlaying || player.timeControlStatus == .waitingToPlayAtSpecifiedRate
      trackSourceManager.request(
        index: idx,
        reason: "error",
        resumeTime: currentTime,
        wasPlaying: shouldResume,
        errorCode: code,
        errorMessage: message
      )
      return
    }
    emitError(code: code, message: message, trackIndex: idx)
  }

  func detachEndObservers() {
    if let endTimeObserver { NotificationCenter.default.removeObserver(endTimeObserver) }
    if let failedEndObserver { NotificationCenter.default.removeObserver(failedEndObserver) }
    itemStatusCancellable?.cancel()
    itemStatusCancellable = nil
    endTimeObserver = nil
    failedEndObserver = nil
    observedItemId = nil
  }

  private func handleItemDidPlayToEnd() {
    let hasNextOrRepeat =
      queueManager.loopMode == .track ||
      (queueManager.loopMode == .autoplay && (autoplayManager.state == .preloading || autoplayManager.state == .staged)) ||
      queueManager.getNextQueueIndex() != nil
    if sleepTimerManager.onTrackCompleted(hasNextOrRepeat: hasNextOrRepeat) {
      return
    }
    if queueManager.loopMode == .track {
      let gen = itemGeneration
      player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
        guard let self, self.itemGeneration == gen else { return }
        self.emitTrackChanged(self.queueManager.currentTrackIndex, reason: "repeated")
        self.player.playImmediately(atRate: self.currentRate)
      }
      return
    }
    if queueManager.loopMode == .autoplay && autoplayManager.onQueueEndedFallback(player: player) { return }
    if queueManager.loopMode == .queue, let firstIdx = queueManager.playbackOrder.first {
      queueManager.skipTo(actualIndex: firstIdx)
      syncPlayer(startingAt: firstIdx, autoplay: true)
      emitTrackChanged(firstIdx, reason: "completed")
      return
    }
    finishQueueEnded()
  }

  func metadataOutput(
    _ output: AVPlayerItemMetadataOutput,
    didOutputTimedMetadataGroups groups: [AVTimedMetadataGroup],
    from track: AVPlayerItemTrack?
  ) {
    let items = groups.flatMap(\.items)
    guard !items.isEmpty else { return }
    Task {
      guard let record = await StreamMetadataParser.parseTimedMetadata(items) else { return }
      await MainActor.run {
        self.icyMetadataManager.onMetadataReceived(record, currentMetadata: self.metadata)
      }
    }
  }

  func emitProgress() {
    var buffered: Double = 0
    if let range = player.currentItem?.loadedTimeRanges.first?.timeRangeValue {
      let end = range.start.seconds + range.duration.seconds
      if end.isFinite && end >= 0 { buffered = end }
    }
    emitEvent("playbackProgress", ["position": currentTime, "bufferedPosition": buffered, "duration": duration])
  }

  func emitPlaybackState(_ state: String, error: String? = nil) {
    if state == lastReportedState && error == nil { return }
    lastReportedState = state
    var payload: [String: Any] = ["state": state]
    if let error { payload["error"] = error }
    emitEvent("playbackStateChanged", payload)
  }

  func emitIsPlayingIfChanged(_ playing: Bool) {
    guard playing != lastReportedIsPlaying else { return }
    lastReportedIsPlaying = playing
    emitEvent("isPlayingChanged", ["isPlaying": playing])
  }

  func emitError(code: String, message: String, trackIndex: Int) {
    hasError = true
    emitIsPlayingIfChanged(false)
    emitEvent("playbackError", ["code": code, "message": message, "trackIndex": trackIndex])
    emitPlaybackState("error")
  }

  func emitQueueChanged(reason: String) {
    emitEvent("queueChanged", [
      "tracks": queueManager.actualQueue.map { $0.toEventDictionary() },
      "playbackOrder": queueManager.playbackOrder,
      "currentIndex": queueManager.currentTrackIndex,
      "reason": reason,
    ])
  }

  func emitTrackChanged(_ index: Int, reason: String) {
    emitEvent("trackChanged", ["track": index, "reason": reason])
    guard queueManager.actualQueue.indices.contains(index) else { return }
    let source = queueManager.actualQueue[index]
    #if os(iOS) && canImport(CarPlay)
    CarPlayManager.shared.setActiveTrackId(source.id)
    #endif
    let meta = Metadata(title: source.title, artist: source.artist, album: source.album, artwork: source.artwork)
    metadata = meta
    if isActiveForLockScreen {
      MediaController.shared.updateNowPlayingInfo(for: self)
    }
    emitMetadataChanged(meta)
  }

  func emitMetadataChanged(_ metadata: Metadata) {
    var dict: [String: Any] = [:]
    if let title = metadata.title { dict["title"] = title }
    if let artist = metadata.artist { dict["artist"] = artist }
    if let album = metadata.album { dict["album"] = album }
    if let artwork = metadata.artwork { dict["artwork"] = artwork }
    emitEvent("metadataChanged", ["metadata": dict])
  }

  func emitRemoteEvent(_ event: String, payload: [String: Any]?) {
    emitEvent(event, payload ?? [:])
  }

  private static func classifyError(_ error: NSError?) -> String {
    guard let error else { return "unknown" }
    if error.domain == NSURLErrorDomain {
      return error.code == NSURLErrorTimedOut ? "timeout" : "network"
    }
    return error.domain == AVFoundationErrorDomain ? "decoding" : "unknown"
  }
}
