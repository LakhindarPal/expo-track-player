import AVFoundation
import Combine
import Foundation

class AudioPlaylist: NSObject {
  let player: AVQueuePlayer

  var isActiveForLockScreen = false
  var metadata: Metadata?
  var remoteControlConfig: RemoteControlConfig?
  var pauseOnDisconnect = true
  var wasPlaying = false
  var currentRate: Float = 1.0

  let updateIntervalSeconds: Double
  let queueManager = QueueManager()
  let emitEvent: (TrackPlayerEvent) -> Void
  let icyMetadataManager = IcyMetadataManager()

  var playerItemsByIndex: [Int: AVPlayerItem] = [:]
  var itemGeneration: Int = 0
  var lastReportedState: PlaybackStateValue = .idle
  var lastReportedIsPlaying: Bool = false
  var isEnded = false
  var hasError = false
  var isDestroyed = false

  var timeObserverToken: Any?
  var cancellables = Set<AnyCancellable>()
  var endTimeObserver: NSObjectProtocol?
  var failedEndObserver: NSObjectProtocol?
  var itemStatusCancellable: AnyCancellable?
  var observedItemId: ObjectIdentifier?
  weak var observedMetadataItem: AVPlayerItem?
  var currentMetadataOutput: AVPlayerItemMetadataOutput?

  lazy var sleepTimerManager = SleepTimerManager(
    onPause: { [weak self] in self?.pause() },
    onPauseAtEndChanged: { [weak self] _ in self?.syncActionAtItemEnd() },
    onStateChanged: { [weak self] timer in
      self?.emitEvent(.sleepTimerChanged(timer: timer))
    },
    onTriggered: { [weak self] mode in
      self?.emitEvent(.sleepTimerComplete(mode: mode))
    }
  )

  lazy var autoplayManager = AutoplayManager(
    emitEvent: { [weak self] event in self?.emitEvent(event) },
    onPromoteToQueue: { [weak self] source, item, alreadyStaged in
      self?.handleAutoplayPromotion(source: source, item: item, alreadyStaged: alreadyStaged)
    },
    onEmitBufferingForWait: { [weak self] in self?.emitPlaybackState(.buffering) },
    onWaitEndedWithoutTrack: { [weak self] in self?.finishQueueEnded() }
  )

  lazy var trackSourceManager = TrackSourceManager(
    onRequest: { [weak self] req in
      self?.emitEvent(
        .trackSourceRequested(
          requestId: req.requestId,
          index: req.index,
          reason: req.reason,
          errorCode: req.errorCode,
          errorMessage: req.errorMessage
        )
      )
    },
    onWaiting: { [weak self] in self?.emitPlaybackState(.buffering) },
    onResolved: { [weak self] req, patch in
      guard let self, self.queueManager.actualQueue.indices.contains(req.index) else { return }
      var updated = self.queueManager.actualQueue[req.index]
      if let uri = patch.uri { updated.uri = uri }
      if let headers = patch.headers { updated.headers = headers }
      if let mimeType = patch.mimeType { updated.mimeType = mimeType }
      if patch.uri != nil && patch.expiresAt == nil {
        updated.expiresAt = nil
      } else if let expiresAt = patch.expiresAt {
        updated.expiresAt = expiresAt
      }
      self.queueManager.updateSource(at: req.index, with: updated)
      self.emitQueueChanged(reason: .replace)
      let mergedUri = updated.uri?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      if mergedUri.isEmpty {
        self.emitError(code: .network, message: "Track source URI is missing", trackIndex: req.index)
        return
      }
      if req.index == self.queueManager.currentTrackIndex {
        let meta = Metadata(title: updated.title, artist: updated.artist, album: updated.album, artwork: updated.artwork, isFavorite: updated.isFavorite)
        self.applyMetadata(meta)
        if patch.uri != nil || patch.expiresAt != nil {
          self.trackSourceManager.resetProactiveAttempt(index: req.index, source: updated)
        }
        self.syncPlayer(startingAt: req.index, autoplay: false, skipProactiveRefresh: true)
        self.seekAndMaybeResume(to: req.resumeTime, shouldResume: req.wasPlaying)
        self.evaluateAutoplay()
      }
    },
    onFailed: { [weak self] req in
      let code = req.errorCode ?? .network
      let message = req.errorMessage ?? (req.reason == .missing
        ? "Track source URI is missing"
        : "Track source URL expired and refresh failed")
      self?.emitError(code: code, message: message, trackIndex: req.index)
    }
  )

  var isLive: Bool { queueManager.getCurrentSource()?.isLive ?? false }
  var isPlaying: Bool { player.timeControlStatus == .playing && player.rate > 0 }
  var shouldPreservePlayback: Bool {
    isPlaying || player.timeControlStatus == .waitingToPlayAtSpecifiedRate
  }

  var supportsNextTrack: Bool {
    queueManager.getNextQueueIndex() != nil ||
      (queueManager.loopMode == .autoplay && !queueManager.isEmpty)
  }

  var supportsPreviousTrack: Bool {
    queueManager.getPreviousQueueIndex() != nil || !queueManager.isEmpty
  }

  var volume: Float {
    get { player.volume }
    set {
      guard newValue.isFinite else { return }
      let clamped = max(0, min(1, newValue))
      guard clamped != player.volume else { return }
      player.volume = clamped
      emitEvent(.volumeChanged(volume: Double(clamped)))
    }
  }

  /// Transient interruption ducking without emitting `volumeChanged` to JS.
  func setTransientDuckVolume(_ newVolume: Float) {
    guard newVolume.isFinite else { return }
    player.volume = max(0, min(1, newVolume))
  }

  var currentTime: Double {
    let seconds = player.currentTime().seconds
    return seconds.isFinite && seconds >= 0 ? seconds : 0
  }

  var duration: Double {
    if isLive { return 0 }
    guard let item = player.currentItem else { return 0 }
    if item.duration.seconds.isFinite && item.duration.seconds > 0 {
      return item.duration.seconds
    }
    if let rangeDur = item.seekableTimeRanges.last?.timeRangeValue.duration.seconds,
       rangeDur.isFinite && rangeDur > 0 {
      return rangeDur
    }
    return queueManager.getCurrentSource()?.duration ?? 0
  }

  init(
    player: AVQueuePlayer,
    intervalMs: Double = 500.0,
    options: SetupOptions? = nil,
    emitEvent: @escaping (TrackPlayerEvent) -> Void
  ) {
    self.player = player
    self.updateIntervalSeconds = max(0.1, intervalMs / 1000.0)
    self.emitEvent = emitEvent
    super.init()

    player.allowsExternalPlayback = false
    player.actionAtItemEnd = .advance
    pauseOnDisconnect = options?.pauseOnDisconnect ?? true

    icyMetadataManager.updateMetadataFromIcy = options?.updateMetadataFromIcy ?? false
    icyMetadataManager.listener = { [weak self] record, mergedMetadata in
      guard let self else { return }
      self.emitEvent(.icyMetadataReceived(record: record))

      if let mergedMetadata {
        self.applyMetadata(mergedMetadata)
      }
    }

    observePlayer()
    registerTimeObserver()
  }

  // MARK: - Transport Controls

  func play(at rate: Float? = nil) {
    guard !queueManager.isEmpty else { return }
    let targetRate = max(0.1, min(2.0, rate ?? currentRate))
    currentRate = targetRate

    try? AVAudioSession.sharedInstance().setActive(true)
    if let idx = queueManager.getCurrentTrackIndex() {
      if trackSourceManager.pending?.index == idx {
        trackSourceManager.updatePending(index: idx, wasPlaying: true)
        return
      }
      if player.currentItem == nil || player.currentItem?.status == .failed || isEnded || hasError {
        hasError = false
        isEnded = false
        syncPlayer(startingAt: idx, autoplay: true)
        return
      }
      if requestProactiveRefreshIfNeeded(index: idx, resumeTime: currentTime, wasPlaying: true) {
        return
      }
    }
    hasError = false
    isEnded = false
    player.defaultRate = targetRate
    player.playImmediately(atRate: targetRate)
    evaluateAutoplay()
  }

  func pause() {
    if let pending = trackSourceManager.pending {
      trackSourceManager.updatePending(index: pending.index, wasPlaying: false)
    }
    player.pause()
    emitProgress()
    if isActiveForLockScreen {
      MediaController.shared.updateNowPlayingInfo(for: self)
    }
  }

  func resumePlayback() {
    play(at: currentRate)
  }

  func stop() {
    if let pending = trackSourceManager.pending {
      trackSourceManager.updatePending(index: pending.index, resumeTime: 0, wasPlaying: false)
    }
    player.pause()
    if queueManager.isEmpty {
      emitIsPlayingIfChanged(false)
      emitPlaybackState(.idle)
      return
    }
    player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
      guard let self else { return }
      self.emitIsPlayingIfChanged(false)
      self.emitPlaybackState(.ready)
      self.emitProgress()
      if self.isActiveForLockScreen {
        MediaController.shared.updateNowPlayingInfo(for: self)
      }
    }
  }

  func setPlaybackRate(_ rate: Float) {
    guard rate.isFinite else { return }
    let clamped = max(0.1, min(2.0, rate))
    guard clamped != currentRate else { return }
    currentRate = clamped
    player.defaultRate = clamped
    if isPlaying {
      player.rate = clamped
    }
    if isActiveForLockScreen {
      MediaController.shared.updateNowPlayingInfo(for: self)
    }
    emitEvent(.playbackSpeedChanged(speed: Double(clamped)))
  }

  func seekTo(seconds: Double) {
    let clamped = seconds.isFinite ? max(0, seconds) : 0
    if let pending = trackSourceManager.pending, pending.index == queueManager.currentTrackIndex {
      trackSourceManager.updatePending(index: pending.index, resumeTime: clamped)
      return
    }
    let time = CMTime(seconds: clamped, preferredTimescale: 1000)
    player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
      guard let self else { return }
      self.emitProgress()
      if self.isActiveForLockScreen {
        MediaController.shared.updateNowPlayingInfo(for: self)
      }
      if self.queueManager.loopMode == .autoplay && !self.sleepTimerManager.shouldPauseAtEnd {
        self.autoplayManager.onProgress(currentTime: clamped, duration: self.duration, isPlaying: self.isPlaying, player: self.player)
      }
    }
  }

  func next() {
    guard !queueManager.isEmpty else { return }
    if queueManager.loopMode == .autoplay && queueManager.isLastInPlaybackOrder() {
      if autoplayManager.onManualNext(player: player) { return }
    }
    guard let nextIdx = queueManager.getNextQueueIndex() else { return }
    let shouldPlay = trackSourceManager.pending?.wasPlaying ?? shouldPreservePlayback
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    queueManager.advanceCursor()
    emitTrackChanged(nextIdx, reason: .skippedNext)

    if let nextItem = playerItemsByIndex[nextIdx],
       nextItem.status != .failed,
       player.items().dropFirst().first === nextItem,
       trackSourceManager.needsProactiveRefresh(index: nextIdx, source: queueManager.actualQueue[nextIdx]) == nil {
      itemGeneration += 1
      hasError = false
      isEnded = false
      icyMetadataManager.reset()
      player.advanceToNextItem()
      playerItemsByIndex = [nextIdx: nextItem]
      attachMetadataOutput(to: nextItem)
      attachEndObservers(to: nextItem)
      ensureNextItemEnqueued()
      if shouldPlay { player.playImmediately(atRate: currentRate) }
    } else {
      syncPlayer(startingAt: nextIdx, autoplay: shouldPlay)
    }
    if trackSourceManager.pending == nil {
      evaluateAutoplay()
    }
  }

  func previous() {
    guard !queueManager.isEmpty else { return }
    guard let prevIdx = queueManager.getPreviousQueueIndex() else {
      seekTo(seconds: 0)
      return
    }
    let shouldPlay = trackSourceManager.pending?.wasPlaying ?? shouldPreservePlayback
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    queueManager.advanceCursorPrevious()
    emitTrackChanged(prevIdx, reason: .skippedPrevious)
    syncPlayer(startingAt: prevIdx, autoplay: shouldPlay)
    if trackSourceManager.pending == nil {
      evaluateAutoplay()
    }
  }

  func nextTrack() { next() }
  func previousTrack() { previous() }

  func skipTo(index: Int) {
    guard queueManager.actualQueue.indices.contains(index) else { return }
    let shouldPlay = trackSourceManager.pending?.wasPlaying ?? shouldPreservePlayback
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    queueManager.skipTo(actualIndex: index)
    emitTrackChanged(index, reason: .skippedTo)
    syncPlayer(startingAt: index, autoplay: shouldPlay)
    if trackSourceManager.pending == nil {
      evaluateAutoplay()
    }
  }

  // MARK: - Modes

  func setLoopMode(_ mode: LoopMode) {
    guard queueManager.loopMode != mode else { return }
    let previous = queueManager.loopMode
    queueManager.loopMode = mode
    if mode != .autoplay { autoplayManager.cancel(player: player) }
    syncActionAtItemEnd()
    emitEvent(.repeatModeChanged(repeatMode: mode))
    if mode == .autoplay && previous != .autoplay {
      evaluateAutoplay()
    } else {
      ensureNextItemEnqueued()
    }
  }

  func setShuffleMode(_ enabled: Bool) {
    guard queueManager.isShuffleEnabled != enabled else { return }
    autoplayManager.cancel(player: player)
    queueManager.setShuffle(enabled: enabled)
    autoplayManager.bumpQueueVersion()
    ensureNextItemEnqueued()
    emitEvent(.shuffleModeChanged(isShuffleEnabled: enabled, playbackOrder: queueManager.playbackOrder))
    evaluateAutoplay()
  }

  func reshuffle(order: [Int]?) {
    guard !queueManager.isEmpty else { return }
    autoplayManager.cancel(player: player)
    queueManager.reshuffle(order: order)
    autoplayManager.bumpQueueVersion()
    ensureNextItemEnqueued()
    emitQueueChanged(reason: .reshuffle)
    emitEvent(.shuffleModeChanged(isShuffleEnabled: queueManager.isShuffleEnabled, playbackOrder: queueManager.playbackOrder))
    evaluateAutoplay()
  }

  // MARK: - Queue Mutations

  func addTracks(_ sources: [AudioSource]) {
    guard !sources.isEmpty else { return }
    autoplayManager.cancel(player: player)
    let wasEmpty = queueManager.isEmpty
    let previousIndex = queueManager.currentTrackIndex
    queueManager.add(sources: sources)
    finishInsertOrAdd(
      wasEmpty: wasEmpty,
      previousIndex: previousIndex,
      pendingWasCurrent: false,
      pendingWasPlaying: false,
      reason: .add
    )
  }

  func insertTracks(_ sources: [AudioSource], at index: Int) {
    guard !sources.isEmpty else { return }
    let insertAt = max(0, min(index, queueManager.count))
    let previousIndex = queueManager.currentTrackIndex
    let pendingWasCurrent = trackSourceManager.pending?.index == previousIndex
    let pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?? shouldPreservePlayback
    cancelTrackSourceIfFrom(insertAt)
    autoplayManager.cancel(player: player)
    let wasEmpty = queueManager.isEmpty
    queueManager.insert(sources: sources, at: index)
    finishInsertOrAdd(
      wasEmpty: wasEmpty,
      previousIndex: previousIndex,
      pendingWasCurrent: pendingWasCurrent && trackSourceManager.pending == nil,
      pendingWasPlaying: pendingWasPlaying,
      reason: .insert
    )
  }

  private func finishInsertOrAdd(
    wasEmpty: Bool,
    previousIndex: Int,
    pendingWasCurrent: Bool,
    pendingWasPlaying: Bool,
    reason: QueueChangedReason
  ) {
    autoplayManager.bumpQueueVersion()
    emitQueueChanged(reason: reason)
    if wasEmpty {
      emitTrackChanged(0, reason: .skippedTo)
      syncPlayer(startingAt: 0, autoplay: false)
    } else {
      let currentIdx = queueManager.currentTrackIndex
      if currentIdx >= 0, let currentItem = player.currentItem {
        playerItemsByIndex = [currentIdx: currentItem]
      } else {
        playerItemsByIndex.removeAll()
      }
      if currentIdx != previousIndex && currentIdx >= 0 {
        emitTrackChanged(currentIdx, reason: .moved)
      }
      if pendingWasCurrent && currentIdx >= 0 {
        syncPlayer(startingAt: currentIdx, autoplay: pendingWasPlaying)
      } else {
        ensureNextItemEnqueued()
      }
    }
    if trackSourceManager.pending == nil {
      evaluateAutoplay()
    }
  }

  func removeTracks(from fromIndex: Int, to toIndex: Int) {
    guard fromIndex >= 0, toIndex > fromIndex, fromIndex < queueManager.count else { return }
    let previousIndex = queueManager.currentTrackIndex
    let pendingWasCurrent = trackSourceManager.pending?.index == previousIndex
    let pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?? shouldPreservePlayback
    cancelTrackSourceIfFrom(fromIndex)
    autoplayManager.cancel(player: player)
    let removedCurrent = previousIndex >= fromIndex && previousIndex < toIndex

    queueManager.remove(from: fromIndex, to: toIndex)
    finishRangeMutation(
      affectedCurrent: removedCurrent,
      indexChanged: queueManager.currentTrackIndex != previousIndex,
      shouldPlay: pendingWasPlaying,
      pendingWasCurrent: pendingWasCurrent && trackSourceManager.pending == nil,
      wasEmpty: false,
      reason: .remove
    )
  }

  func replaceTracks(from fromIndex: Int, to toIndex: Int, with sources: [AudioSource]) {
    guard fromIndex >= 0, toIndex >= fromIndex, fromIndex <= queueManager.count else { return }
    let safeTo = min(toIndex, queueManager.count)
    if fromIndex == safeTo && sources.isEmpty { return }
    let wasEmpty = queueManager.isEmpty
    let previousIndex = queueManager.currentTrackIndex
    let pendingWasCurrent = trackSourceManager.pending?.index == previousIndex
    let pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?? shouldPreservePlayback
    cancelTrackSourceIfFrom(fromIndex)
    autoplayManager.cancel(player: player)
    let replacedCurrent = previousIndex >= fromIndex && previousIndex < safeTo

    queueManager.replace(from: fromIndex, to: toIndex, with: sources)
    finishRangeMutation(
      affectedCurrent: replacedCurrent || wasEmpty,
      indexChanged: queueManager.currentTrackIndex != previousIndex,
      shouldPlay: wasEmpty ? false : pendingWasPlaying,
      pendingWasCurrent: pendingWasCurrent && trackSourceManager.pending == nil,
      wasEmpty: wasEmpty,
      reason: .replace
    )
  }

  private func finishRangeMutation(
    affectedCurrent: Bool,
    indexChanged: Bool,
    shouldPlay: Bool,
    pendingWasCurrent: Bool,
    wasEmpty: Bool,
    reason: QueueChangedReason
  ) {
    autoplayManager.bumpQueueVersion()
    playerItemsByIndex.removeAll()
    if queueManager.isEmpty {
      resetToEmptyQueue(reason: reason, emitIdle: true)
      return
    }
    emitQueueChanged(reason: reason)
    let trackReason: TrackChangedReason = wasEmpty ? .skippedTo : (reason == .remove ? .removed : .replaced)
    let currentIdx = queueManager.currentTrackIndex
    if affectedCurrent {
      emitTrackChanged(currentIdx, reason: trackReason)
      syncPlayer(startingAt: currentIdx, autoplay: shouldPlay)
    } else {
      if currentIdx >= 0, let currentItem = player.currentItem {
        playerItemsByIndex = [currentIdx: currentItem]
      }
      if indexChanged && currentIdx >= 0 {
        emitTrackChanged(currentIdx, reason: trackReason)
      }
      if pendingWasCurrent && currentIdx >= 0 {
        syncPlayer(startingAt: currentIdx, autoplay: shouldPlay)
      } else {
        ensureNextItemEnqueued()
      }
    }
    if trackSourceManager.pending == nil {
      evaluateAutoplay()
    }
  }

  func move(from fromIndex: Int, to toIndex: Int) {
    guard queueManager.actualQueue.indices.contains(fromIndex) else { return }
    let clampedTo = max(0, min(toIndex, queueManager.count - 1))
    guard fromIndex != clampedTo else { return }
    let previousIndex = queueManager.currentTrackIndex
    let pendingWasCurrent = trackSourceManager.pending?.index == previousIndex
    let pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?? shouldPreservePlayback
    cancelTrackSourceIfInRange(min(fromIndex, clampedTo), max(fromIndex, clampedTo))
    autoplayManager.cancel(player: player)
    queueManager.move(from: fromIndex, to: toIndex)
    autoplayManager.bumpQueueVersion()
    let currentIdx = queueManager.currentTrackIndex
    if currentIdx >= 0, let currentItem = player.currentItem {
      playerItemsByIndex = [currentIdx: currentItem]
    } else {
      playerItemsByIndex.removeAll()
    }
    emitQueueChanged(reason: .move)
    if currentIdx != previousIndex && currentIdx >= 0 {
      emitTrackChanged(currentIdx, reason: .moved)
    }
    if pendingWasCurrent && trackSourceManager.pending == nil && currentIdx >= 0 {
      syncPlayer(startingAt: currentIdx, autoplay: pendingWasPlaying)
    } else {
      ensureNextItemEnqueued()
    }
    if trackSourceManager.pending == nil {
      evaluateAutoplay()
    }
  }

  func setQueue(_ sources: [AudioSource], options: SetQueueOptions? = nil) {
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    icyMetadataManager.reset()
    hasError = false
    isEnded = false
    let reason: QueueChangedReason = sources.isEmpty ? .clear : (queueManager.isEmpty ? .add : .replace)
    let startPlaying = options?.startPlaying ?? false
    queueManager.setQueue(sources, startIndex: options?.startIndex)
    autoplayManager.bumpQueueVersion()
    playerItemsByIndex.removeAll()

    if let idx = queueManager.getCurrentTrackIndex() {
      emitQueueChanged(reason: reason)
      emitTrackChanged(idx, reason: .skippedTo)
      syncPlayer(startingAt: idx, autoplay: startPlaying)
      if trackSourceManager.pending == nil {
        evaluateAutoplay()
      }
    } else {
      resetToEmptyQueue(reason: .clear, emitIdle: true)
    }
  }

  func clear() {
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    queueManager.clear()
    autoplayManager.bumpQueueVersion()
    playerItemsByIndex.removeAll()
    resetToEmptyQueue(reason: .clear, emitIdle: true)
    AudioUtils.cleanupTempFiles()
  }

  func applyMetadata(_ newMetadata: Metadata) {
    metadata = newMetadata
    if isActiveForLockScreen {
      MediaController.shared.updateNowPlayingInfo(for: self)
    }
    emitMetadataChanged(newMetadata)
  }

  private func resetToEmptyQueue(reason: QueueChangedReason, emitIdle: Bool) {
    clearSleepTimer()
    icyMetadataManager.reset()
    hasError = false
    isEnded = false
    metadata = nil
    player.pause()
    player.removeAllItems()
    #if os(iOS) && canImport(CarPlay)
    CarPlayManager.shared.setActiveTrackId(nil)
    #endif
    if isActiveForLockScreen {
      MediaController.shared.updateNowPlayingInfo(for: self)
    }
    emitQueueChanged(reason: reason)
    if emitIdle {
      emitIsPlayingIfChanged(false)
      emitPlaybackState(.idle)
    }
    emitProgress()
  }

  private func seekAndMaybeResume(to seconds: Double, shouldResume: Bool) {
    if seconds > 0 {
      let time = CMTime(seconds: seconds, preferredTimescale: 1000)
      player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
        guard let self else { return }
        self.emitProgress()
        if shouldResume { self.play(at: self.currentRate) }
      }
    } else if shouldResume {
      play(at: currentRate)
    }
  }

  // MARK: - Autoplay & Sleep Timer

  func setAutoplayTrack(requestId: String, source: AudioSource?) {
    autoplayManager.setAutoplayTrack(requestId: requestId, source: source, player: player)
  }

  func setTrackSourceListenerEnabled(_ enabled: Bool) {
    trackSourceManager.hasListener = enabled
    if !enabled && trackSourceManager.pending != nil {
      trackSourceManager.cancel()
      emitPlaybackState(player.currentItem != nil ? .ready : .idle)
    }
  }

  func resolveTrackSource(requestId: String, patch: TrackSourcePatch?) {
    trackSourceManager.resolve(requestId: requestId, patch: patch)
  }

  private func cancelTrackSourceIfFrom(_ fromIndex: Int) {
    trackSourceManager.cancelIfFrom(fromIndex)
  }

  private func cancelTrackSourceIfInRange(_ low: Int, _ high: Int) {
    trackSourceManager.cancelIfInRange(low, high)
  }

  func setSleepTimer(_ durationSeconds: Double) {
    sleepTimerManager.startDuration(durationSeconds)
  }

  func setSleepTimerTracks(_ count: Int) {
    sleepTimerManager.startTracks(count)
  }

  func clearSleepTimer() {
    sleepTimerManager.clear()
  }

  // AVQueuePlayer must pause at item end for both RepeatMode.Track and the final sleep-timer track.
  func syncActionAtItemEnd() {
    player.actionAtItemEnd = (queueManager.loopMode == .track || sleepTimerManager.shouldPauseAtEnd)
      ? .pause
      : .advance
  }

  func setActiveForLockScreen(options: RemoteControlConfig?) {
    remoteControlConfig = options
    MediaController.shared.setActivePlayable(self, options: options)
  }

  func handleMediaServicesReset() {
    guard let idx = queueManager.getCurrentTrackIndex() else { return }
    let pos = currentTime
    let shouldResume = wasPlaying
    syncPlayer(startingAt: idx, autoplay: false)
    seekAndMaybeResume(to: pos, shouldResume: shouldResume)
  }

  func destroy() {
    guard !isDestroyed else { return }
    isDestroyed = true
    clearSleepTimer()
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    detachEndObservers()
    if let existing = currentMetadataOutput {
      observedMetadataItem?.remove(existing)
      currentMetadataOutput = nil
      observedMetadataItem = nil
    }
    if let timeObserverToken {
      player.removeTimeObserver(timeObserverToken)
      self.timeObserverToken = nil
    }
    cancellables.removeAll()
    if isActiveForLockScreen {
      isActiveForLockScreen = false
      MediaController.shared.setActivePlayable(nil)
    }
    player.pause()
    player.removeAllItems()
    playerItemsByIndex.removeAll()
    AudioUtils.cleanupTempFiles()
  }

  deinit {
    destroy()
  }
}
