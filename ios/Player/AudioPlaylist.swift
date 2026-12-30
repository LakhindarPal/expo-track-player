import AVFoundation
import Combine
import Foundation

class AudioPlaylist: NSObject, LockScreenPlayable {
  let id: String = UUID().uuidString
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
  var pendingAutoplayTransitionIndex: Int?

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
      if req.index == self.queueManager.currentTrackIndex {
        self.syncPlayer(startingAt: req.index, autoplay: false, skipProactiveRefresh: true)
        if req.resumeTime > 0 {
          Task { [weak self] in
            await self?.seekTo(seconds: req.resumeTime)
            if req.wasPlaying { self?.play(at: self?.currentRate) }
          }
        } else if req.wasPlaying {
          self.play(at: self.currentRate)
        }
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

  var lockScreenPlayer: AVPlayer { player }
  var isLive: Bool { queueManager.getCurrentSource()?.isLive ?? false }
  var isPlaying: Bool { player.timeControlStatus == .playing && player.rate > 0 }
  private var shouldPreservePlayback: Bool {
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
      let clamped = max(0, min(1, newValue))
      guard clamped != player.volume else { return }
      player.volume = clamped
      emitEvent(.volumeChanged(volume: Double(clamped)))
    }
  }

  var currentTime: Double {
    let seconds = player.currentTime().seconds
    return seconds.isFinite && seconds >= 0 ? seconds : 0
  }

  var duration: Double {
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
        self.metadata = mergedMetadata
        if self.isActiveForLockScreen {
          MediaController.shared.updateNowPlayingInfo(for: self)
        }
        self.emitMetadataChanged(mergedMetadata)
      }
    }

    observePlayer()
    registerTimeObserver()
  }

  // MARK: - Transport Controls

  func play(at rate: Float? = nil) {
    let targetRate = max(0.1, min(2.0, rate ?? currentRate))
    currentRate = targetRate
    hasError = false
    isEnded = false

    try? AVAudioSession.sharedInstance().setActive(true)
    if player.currentItem == nil, let idx = queueManager.getCurrentTrackIndex() {
      syncPlayer(startingAt: idx, autoplay: true)
      return
    }
    if let idx = queueManager.getCurrentTrackIndex(),
       requestProactiveRefreshIfNeeded(index: idx, resumeTime: currentTime, wasPlaying: true) {
      return
    }
    player.defaultRate = targetRate
    player.playImmediately(atRate: targetRate)
    evaluateAutoplay()
  }

  func pause() {
    player.pause()
    if isActiveForLockScreen {
      MediaController.shared.updateNowPlayingInfo(for: self)
    }
  }

  func resumePlayback() {
    play(at: currentRate)
  }

  func stop() {
    clearSleepTimer()
    autoplayManager.cancel(player: player)
    clear()
    isEnded = false
    hasError = false
    emitIsPlayingIfChanged(false)
    emitPlaybackState(.idle)
  }

  func setPlaybackRate(_ rate: Float) {
    let clamped = max(0.1, min(2.0, rate))
    guard clamped != currentRate else { return }
    currentRate = clamped
    player.defaultRate = clamped
    if isPlaying {
      player.rate = clamped
    }
    emitEvent(.playbackSpeedChanged(speed: Double(clamped)))
  }

  func seekTo(seconds: Double) async {
    let clamped = max(0, seconds)
    let time = CMTime(seconds: clamped, preferredTimescale: 1000)
    await player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero)
    emitProgress()
    if queueManager.loopMode == .autoplay {
      autoplayManager.onProgress(currentTime: clamped, duration: duration, isPlaying: isPlaying, player: player)
    }
  }

  func next() {
    if queueManager.loopMode == .autoplay && queueManager.isLastInPlaybackOrder() {
      if autoplayManager.onManualNext(player: player) { return }
    }
    guard let nextIdx = queueManager.getNextQueueIndex() else { return }
    let shouldPlay = shouldPreservePlayback
    queueManager.advanceCursor()
    if let nextItem = playerItemsByIndex[nextIdx], player.items().dropFirst().first === nextItem {
      player.advanceToNextItem()
      if shouldPlay { player.playImmediately(atRate: currentRate) }
    } else {
      syncPlayer(startingAt: nextIdx, autoplay: shouldPlay)
    }
    emitTrackChanged(nextIdx, reason: .skippedNext)
    evaluateAutoplay()
  }

  func previous() {
    if currentTime > 3.0 {
      Task { await seekTo(seconds: 0) }
      return
    }
    autoplayManager.cancel(player: player)
    guard let prevIdx = queueManager.getPreviousQueueIndex() else {
      Task { await seekTo(seconds: 0) }
      return
    }
    let shouldPlay = shouldPreservePlayback
    queueManager.advanceCursorPrevious()
    syncPlayer(startingAt: prevIdx, autoplay: shouldPlay)
    emitTrackChanged(prevIdx, reason: .skippedPrevious)
    evaluateAutoplay()
  }

  func nextTrack() { next() }
  func previousTrack() { previous() }

  func skipTo(index: Int) {
    guard queueManager.actualQueue.indices.contains(index) else { return }
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    let shouldPlay = shouldPreservePlayback
    queueManager.skipTo(actualIndex: index)
    syncPlayer(startingAt: index, autoplay: shouldPlay)
    emitTrackChanged(index, reason: .skippedTo)
    evaluateAutoplay()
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
    autoplayManager.cancel(player: player)
    queueManager.setShuffle(enabled: enabled)
    autoplayManager.bumpQueueVersion()
    ensureNextItemEnqueued()
    emitEvent(.shuffleModeChanged(isShuffleEnabled: enabled, playbackOrder: queueManager.playbackOrder))
    evaluateAutoplay()
  }

  func reshuffle(order: [Int]?) {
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
    finishInsertOrAdd(wasEmpty: wasEmpty, previousIndex: previousIndex, reason: .add)
  }

  func insertTracks(_ sources: [AudioSource], at index: Int) {
    guard !sources.isEmpty else { return }
    let insertAt = max(0, min(index, queueManager.count))
    cancelTrackSourceIfFrom(insertAt)
    autoplayManager.cancel(player: player)
    let wasEmpty = queueManager.isEmpty
    let previousIndex = queueManager.currentTrackIndex
    queueManager.insert(sources: sources, at: index)
    finishInsertOrAdd(wasEmpty: wasEmpty, previousIndex: previousIndex, reason: .insert)
  }

  private func finishInsertOrAdd(wasEmpty: Bool, previousIndex: Int, reason: QueueChangedReason) {
    autoplayManager.bumpQueueVersion()
    if wasEmpty { syncPlayer(startingAt: 0, autoplay: false) } else { ensureNextItemEnqueued() }
    emitQueueChanged(reason: reason)
    if wasEmpty {
      emitTrackChanged(0, reason: .skippedTo)
    } else if queueManager.currentTrackIndex != previousIndex {
      emitTrackChanged(queueManager.currentTrackIndex, reason: .moved)
    }
    evaluateAutoplay()
  }

  func removeTracks(from fromIndex: Int, to toIndex: Int) {
    guard fromIndex >= 0, toIndex > fromIndex, fromIndex < queueManager.count else { return }
    cancelTrackSourceIfFrom(fromIndex)
    autoplayManager.cancel(player: player)
    let previousIndex = queueManager.currentTrackIndex
    let removedCurrent = previousIndex >= fromIndex && previousIndex < toIndex
    let shouldPlay = shouldPreservePlayback

    queueManager.remove(from: fromIndex, to: toIndex)
    finishRangeMutation(
      affectedCurrent: removedCurrent,
      indexChanged: queueManager.currentTrackIndex != previousIndex,
      shouldPlay: shouldPlay,
      reason: .remove
    )
  }

  func replaceTracks(from fromIndex: Int, to toIndex: Int, with sources: [AudioSource]) {
    guard fromIndex >= 0, toIndex >= fromIndex, fromIndex <= queueManager.count else { return }
    cancelTrackSourceIfFrom(fromIndex)
    autoplayManager.cancel(player: player)
    let previousIndex = queueManager.currentTrackIndex
    let replacedCurrent = previousIndex >= fromIndex && previousIndex < toIndex
    let shouldPlay = shouldPreservePlayback

    queueManager.replace(from: fromIndex, to: toIndex, with: sources)
    finishRangeMutation(
      affectedCurrent: replacedCurrent,
      indexChanged: queueManager.currentTrackIndex != previousIndex,
      shouldPlay: shouldPlay,
      reason: .replace
    )
  }

  private func finishRangeMutation(
    affectedCurrent: Bool,
    indexChanged: Bool,
    shouldPlay: Bool,
    reason: QueueChangedReason
  ) {
    autoplayManager.bumpQueueVersion()
    playerItemsByIndex.removeAll()
    if queueManager.isEmpty {
      clearSleepTimer()
      player.removeAllItems()
      emitQueueChanged(reason: reason)
      emitPlaybackState(.idle)
      return
    }
    let trackReason: TrackChangedReason = reason == .remove ? .removed : .replaced
    if affectedCurrent {
      syncPlayer(startingAt: queueManager.currentTrackIndex, autoplay: shouldPlay)
      emitQueueChanged(reason: reason)
      emitTrackChanged(queueManager.currentTrackIndex, reason: trackReason)
    } else {
      ensureNextItemEnqueued()
      emitQueueChanged(reason: reason)
      if indexChanged {
        emitTrackChanged(queueManager.currentTrackIndex, reason: trackReason)
      }
    }
    evaluateAutoplay()
  }

  func move(from fromIndex: Int, to toIndex: Int) {
    guard queueManager.actualQueue.indices.contains(fromIndex) else { return }
    let clampedTo = max(0, min(toIndex, queueManager.count - 1))
    guard fromIndex != clampedTo else { return }
    cancelTrackSourceIfInRange(min(fromIndex, clampedTo), max(fromIndex, clampedTo))
    autoplayManager.cancel(player: player)
    let previousIndex = queueManager.currentTrackIndex
    queueManager.move(from: fromIndex, to: toIndex)
    autoplayManager.bumpQueueVersion()
    playerItemsByIndex.removeAll()
    ensureNextItemEnqueued()
    emitQueueChanged(reason: .move)
    if queueManager.currentTrackIndex != previousIndex {
      emitTrackChanged(queueManager.currentTrackIndex, reason: .moved)
    }
    evaluateAutoplay()
  }

  func setQueue(_ sources: [AudioSource], options: SetQueueOptions? = nil) {
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    let reason: QueueChangedReason = sources.isEmpty ? .clear : (queueManager.isEmpty ? .add : .replace)
    let startPlaying = options?.startPlaying ?? false
    queueManager.setQueue(sources, startIndex: options?.startIndex)
    autoplayManager.bumpQueueVersion()
    playerItemsByIndex.removeAll()

    if let idx = queueManager.getCurrentTrackIndex() {
      syncPlayer(startingAt: idx, autoplay: startPlaying)
      emitQueueChanged(reason: reason)
      emitTrackChanged(idx, reason: .skippedTo)
      evaluateAutoplay()
    } else {
      clearSleepTimer()
      player.removeAllItems()
      emitQueueChanged(reason: .clear)
      emitPlaybackState(.idle)
    }
  }

  func clear() {
    clearSleepTimer()
    autoplayManager.cancel(player: player)
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
    player.pause()
    player.removeAllItems()
    playerItemsByIndex.removeAll()
    queueManager.clear()
    autoplayManager.bumpQueueVersion()
    metadata = nil
    emitQueueChanged(reason: .clear)
  }

  // MARK: - Autoplay & Sleep Timer

  func setAutoplayTrack(requestId: String, source: AudioSource?) {
    autoplayManager.setAutoplayTrack(requestId: requestId, source: source, player: player)
  }

  func setTrackSourceListenerEnabled(_ enabled: Bool) {
    trackSourceManager.hasListener = enabled
    if !enabled {
      trackSourceManager.cancel()
    }
  }

  func resolveTrackSource(requestId: String, patch: TrackSourcePatch?) {
    trackSourceManager.resolve(requestId: requestId, patch: patch)
  }

  private func cancelTrackSourceIfFrom(_ fromIndex: Int) {
    guard let pending = trackSourceManager.pending, pending.index >= fromIndex else { return }
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
  }

  private func cancelTrackSourceIfInRange(_ low: Int, _ high: Int) {
    guard let pending = trackSourceManager.pending,
          pending.index >= low,
          pending.index <= high else { return }
    trackSourceManager.cancel()
    trackSourceManager.resetAttemptState()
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

  func setActiveForLockScreen(_ active: Bool, metadata: Metadata?, options: RemoteControlConfig?) {
    if active {
      if let metadata { self.metadata = metadata }
      remoteControlConfig = options
      MediaController.shared.setActivePlayable(self, options: options)
    } else {
      isActiveForLockScreen = false
      MediaController.shared.setActivePlayable(nil)
    }
  }

  func handleMediaServicesReset() {
    guard let idx = queueManager.getCurrentTrackIndex() else { return }
    let pos = currentTime
    let shouldResume = wasPlaying
    syncPlayer(startingAt: idx, autoplay: false)
    Task {
      await seekTo(seconds: pos)
      if shouldResume { play(at: currentRate) }
    }
  }

  func destroy() {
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
      MediaController.shared.setActivePlayable(nil)
      isActiveForLockScreen = false
    }
    player.pause()
    player.removeAllItems()
    playerItemsByIndex.removeAll()
  }

  deinit {
    destroy()
  }
}
