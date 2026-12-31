import MediaPlayer
import AVFoundation

class MediaController {
  static let shared = MediaController()

  private weak var activePlayable: AudioPlaylist?
  private let remoteCommandCenter = MPRemoteCommandCenter.shared()
  private let nowPlayingInfoCenter = MPNowPlayingInfoCenter.default()
  private var hasRegisteredTargets = false

  private var artworkCache: [URL: MPMediaItemArtwork] = [:]
  private var failedArtworkUrls = Set<URL>()
  private var currentArtworkUrl: URL?
  private var artworkTask: Task<Void, Never>?
  private var metadataTask: Task<Void, Never>?
  private var metadataItemIdentifier: ObjectIdentifier?
  private var currentOptions: RemoteControlConfig?
  private var isLiveStream = false
  private var lastSupportsNext = false
  private var lastSupportsPrev = false

  func setActivePlayable(_ playable: AudioPlaylist?, options: RemoteControlConfig? = nil) {
    performOnMain {
      self.setActivePlayableOnMain(playable, options: options)
    }
  }

  func updateNowPlayingInfo(for playable: AudioPlaylist) {
    performOnMain {
      self.updateNowPlayingInfoOnMain(for: playable)
    }
  }

  func refreshActivePlayable(_ playable: AudioPlaylist, options: RemoteControlConfig?) {
    performOnMain {
      guard playable === self.activePlayable else { return }
      self.currentOptions = options
      self.isLiveStream = options?.isLiveStream ?? playable.isLive
      self.lastSupportsNext = playable.supportsNextTrack
      self.lastSupportsPrev = playable.supportsPreviousTrack
      self.applyRemoteCommandStates(options: options)
      self.updateNowPlayingInfoOnMain(for: playable)
    }
  }

  private func setActivePlayableOnMain(_ playable: AudioPlaylist?, options: RemoteControlConfig? = nil) {
    if let previous = activePlayable, previous !== playable {
      previous.isActiveForLockScreen = false
      resetArtworkAndMetadataTasks()
    }

    activePlayable = playable
    currentOptions = options
    playable?.isActiveForLockScreen = true
    isLiveStream = options?.isLiveStream ?? playable?.isLive ?? false
    lastSupportsNext = playable?.supportsNextTrack ?? false
    lastSupportsPrev = playable?.supportsPreviousTrack ?? false

    if let playable {
      registerRemoteCommandTargetsOnce()
      applyRemoteCommandStates(options: options)
      updateNowPlayingInfoOnMain(for: playable)
    } else {
      disableRemoteCommands()
      clearNowPlayingInfoOnMain()
    }
  }

  private func updateNowPlayingInfoOnMain(for playable: AudioPlaylist) {
    guard playable === activePlayable else { return }

    let effectiveIsLive = currentOptions?.isLiveStream ?? playable.isLive
    let supportsNext = playable.supportsNextTrack
    let supportsPrev = playable.supportsPreviousTrack
    if effectiveIsLive != isLiveStream || supportsNext != lastSupportsNext || supportsPrev != lastSupportsPrev {
      isLiveStream = effectiveIsLive
      lastSupportsNext = supportsNext
      lastSupportsPrev = supportsPrev
      applyRemoteCommandStates(options: currentOptions)
    }

    let currentItemIdentifier = playable.player.currentItem.map { ObjectIdentifier($0) }
    var nowPlayingInfo = nowPlayingInfoCenter.nowPlayingInfo ?? [String: Any]()
    applyPlaybackInfo(&nowPlayingInfo, for: playable)
    let isFav = playable.metadata?.isFavorite ?? playable.queueManager.getCurrentSource()?.isFavorite ?? false
    remoteCommandCenter.likeCommand.isActive = isFav

    if let userMetadata = playable.metadata {
      metadataTask?.cancel()
      metadataTask = nil
      metadataItemIdentifier = nil
      applyUserMetadata(&nowPlayingInfo, from: userMetadata)
      applyArtwork(&nowPlayingInfo, from: userMetadata, for: playable)
    } else {
      artworkTask?.cancel()
      artworkTask = nil
      currentArtworkUrl = nil
      nowPlayingInfo.removeValue(forKey: MPMediaItemPropertyArtwork)
      loadAssetMetadataIfNeeded(for: playable, currentItemIdentifier: currentItemIdentifier)
    }

    nowPlayingInfoCenter.nowPlayingInfo = nowPlayingInfo
  }

  private func applyPlaybackInfo(_ info: inout [String: Any], for playable: AudioPlaylist) {
    if isLiveStream {
      info[MPNowPlayingInfoPropertyIsLiveStream] = true
      info.removeValue(forKey: MPMediaItemPropertyPlaybackDuration)
      info.removeValue(forKey: MPNowPlayingInfoPropertyElapsedPlaybackTime)
    } else {
      info.removeValue(forKey: MPNowPlayingInfoPropertyIsLiveStream)
      if playable.duration.isFinite && playable.duration > 0 {
        info[MPMediaItemPropertyPlaybackDuration] = playable.duration
      } else {
        info.removeValue(forKey: MPMediaItemPropertyPlaybackDuration)
      }
      info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = playable.currentTime
    }
    info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = playable.currentRate
    info[MPNowPlayingInfoPropertyPlaybackRate] = playable.isPlaying ? playable.player.rate : 0.0
    info[MPNowPlayingInfoPropertyMediaType] = MPNowPlayingInfoMediaType.audio.rawValue
  }

  private func applyUserMetadata(_ info: inout [String: Any], from metadata: Metadata) {
    updateInfo(&info, key: MPMediaItemPropertyTitle, value: metadata.title)
    updateInfo(&info, key: MPMediaItemPropertyArtist, value: metadata.artist)
    updateInfo(&info, key: MPMediaItemPropertyAlbumTitle, value: metadata.album)
  }

  private func updateInfo(_ info: inout [String: Any], key: String, value: Any?) {
    if let value {
      info[key] = value
    } else {
      info.removeValue(forKey: key)
    }
  }

  private func loadAssetMetadataIfNeeded(
    for playable: AudioPlaylist,
    currentItemIdentifier: ObjectIdentifier?
  ) {
    guard let itemId = currentItemIdentifier,
          metadataItemIdentifier != itemId,
          let asset = playable.player.currentItem?.asset as? AVURLAsset else {
      return
    }
    metadataTask?.cancel()
    metadataItemIdentifier = itemId
    metadataTask = Task { [weak self, weak playable] in
      let items = (try? await asset.load(.commonMetadata)) ?? []
      guard !Task.isCancelled else { return }
      var title: String?
      var artist: String?
      var album: String?
      var artwork: MPMediaItemArtwork?

      for item in items {
        guard !Task.isCancelled else { return }
        switch item.commonKey {
        case .commonKeyTitle:
          title = try? await item.load(.stringValue)
        case .commonKeyArtist:
          artist = try? await item.load(.stringValue)
        case .commonKeyAlbumName:
          album = try? await item.load(.stringValue)
        case .commonKeyArtwork:
          #if canImport(UIKit)
          if let data = try? await item.load(.dataValue), let image = UIImage(data: data) {
            artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
          }
          #endif
        default:
          break
        }
      }

      guard !Task.isCancelled else { return }
      await MainActor.run {
        guard let self, let playable,
              self.activePlayable === playable,
              self.metadataItemIdentifier == itemId,
              playable.metadata == nil else {
          return
        }
        var info = self.nowPlayingInfoCenter.nowPlayingInfo ?? [String: Any]()
        if let title { info[MPMediaItemPropertyTitle] = title }
        if let artist { info[MPMediaItemPropertyArtist] = artist }
        if let album { info[MPMediaItemPropertyAlbumTitle] = album }
        if let artwork { info[MPMediaItemPropertyArtwork] = artwork }
        self.nowPlayingInfoCenter.nowPlayingInfo = info
      }
    }
  }

  private func applyArtwork(
    _ info: inout [String: Any],
    from metadata: Metadata,
    for playable: AudioPlaylist
  ) {
    guard let artworkString = metadata.artwork, !artworkString.isEmpty,
          let artworkUrl = artworkString.hasPrefix("/")
            ? URL(fileURLWithPath: artworkString)
            : URL(string: artworkString) else {
      artworkTask?.cancel()
      artworkTask = nil
      currentArtworkUrl = nil
      info.removeValue(forKey: MPMediaItemPropertyArtwork)
      return
    }

    if let cached = artworkCache[artworkUrl] {
      artworkTask?.cancel()
      artworkTask = nil
      currentArtworkUrl = artworkUrl
      info[MPMediaItemPropertyArtwork] = cached
      return
    }

    if failedArtworkUrls.contains(artworkUrl) {
      info.removeValue(forKey: MPMediaItemPropertyArtwork)
      return
    }

    if currentArtworkUrl == artworkUrl && artworkTask != nil {
      return
    }

    artworkTask?.cancel()
    currentArtworkUrl = artworkUrl
    artworkTask = Task.detached(priority: .utility) { [weak self, weak playable] in
      var loadedArtwork: MPMediaItemArtwork?
      #if canImport(UIKit)
      if artworkUrl.isFileURL {
        if let data = try? Data(contentsOf: artworkUrl),
           !Task.isCancelled,
           let image = UIImage(data: data) {
          loadedArtwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        }
      } else if let (data, response) = try? await URLSession.shared.data(from: artworkUrl),
                let http = response as? HTTPURLResponse,
                (200..<300).contains(http.statusCode),
                !Task.isCancelled,
                let image = UIImage(data: data) {
        loadedArtwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
      }
      #endif

      guard !Task.isCancelled else { return }
      await MainActor.run {
        guard let self else { return }
        if self.currentArtworkUrl == artworkUrl {
          self.artworkTask = nil
        }
        guard let loadedArtwork else {
          self.failedArtworkUrls.insert(artworkUrl)
          return
        }
        if self.artworkCache.count >= 20 {
          self.artworkCache.removeAll()
        }
        self.artworkCache[artworkUrl] = loadedArtwork
        guard let playable,
              self.activePlayable === playable,
              self.currentArtworkUrl == artworkUrl else {
          return
        }
        var latestInfo = self.nowPlayingInfoCenter.nowPlayingInfo ?? [String: Any]()
        latestInfo[MPMediaItemPropertyArtwork] = loadedArtwork
        self.nowPlayingInfoCenter.nowPlayingInfo = latestInfo
      }
    }
  }

  private func clearNowPlayingInfoOnMain() {
    nowPlayingInfoCenter.nowPlayingInfo = nil
    activePlayable = nil
    currentOptions = nil
    isLiveStream = false
    lastSupportsNext = false
    lastSupportsPrev = false
    resetArtworkAndMetadataTasks()
  }

  private func performOnMain(_ operation: @escaping () -> Void) {
    if Thread.isMainThread {
      operation()
    } else {
      DispatchQueue.main.async(execute: operation)
    }
  }

  private func resetArtworkAndMetadataTasks() {
    artworkTask?.cancel()
    artworkTask = nil
    metadataTask?.cancel()
    metadataTask = nil
    currentArtworkUrl = nil
    metadataItemIdentifier = nil
    failedArtworkUrls.removeAll()
  }

  /// Registers all MPRemoteCommandCenter targets exactly once per lifetime (RNTP v5 #2664 fix).
  /// Subsequent configuration changes only mutate `isEnabled` / `preferredIntervals`.
  private func registerRemoteCommandTargetsOnce() {
    guard !hasRegisteredTargets else { return }
    hasRegisteredTargets = true

    remoteCommandCenter.playCommand.addTarget { [weak self] _ in
      guard let playlist = self?.activePlayable else { return .commandFailed }
      playlist.emitEvent(.remotePlay)
      playlist.play(at: playlist.currentRate > 0 ? playlist.currentRate : 1.0)
      return .success
    }

    remoteCommandCenter.pauseCommand.addTarget { [weak self] _ in
      guard let playlist = self?.activePlayable else { return .commandFailed }
      playlist.emitEvent(.remotePause)
      playlist.pause()
      return .success
    }

    remoteCommandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let playlist = self?.activePlayable else { return .commandFailed }
      if playlist.isPlaying {
        playlist.emitEvent(.remotePause)
        playlist.pause()
      } else {
        playlist.emitEvent(.remotePlay)
        playlist.play(at: playlist.currentRate > 0 ? playlist.currentRate : 1.0)
      }
      return .success
    }

    remoteCommandCenter.stopCommand.addTarget { [weak self] _ in
      guard let playlist = self?.activePlayable else { return .commandFailed }
      playlist.emitEvent(.remoteStop)
      playlist.stop()
      return .success
    }

    remoteCommandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let playlist = self?.activePlayable,
            let positionEvent = event as? MPChangePlaybackPositionCommandEvent,
            positionEvent.positionTime.isFinite else {
        return .commandFailed
      }
      let pos = max(0, positionEvent.positionTime)
      playlist.emitEvent(.remoteSeek(position: pos))
      playlist.seekTo(seconds: pos)
      return .success
    }

    remoteCommandCenter.skipForwardCommand.addTarget { [weak self] event in
      guard let self, !self.isLiveStream,
            let playlist = self.activePlayable,
            let skipEvent = event as? MPSkipIntervalCommandEvent,
            skipEvent.interval.isFinite else {
        return .commandFailed
      }
      let targetSeconds = max(0, playlist.currentTime + skipEvent.interval)
      playlist.emitEvent(.remoteForward(interval: skipEvent.interval))
      playlist.seekTo(seconds: targetSeconds)
      return .success
    }

    remoteCommandCenter.skipBackwardCommand.addTarget { [weak self] event in
      guard let self, !self.isLiveStream,
            let playlist = self.activePlayable,
            let skipEvent = event as? MPSkipIntervalCommandEvent,
            skipEvent.interval.isFinite else {
        return .commandFailed
      }
      let targetSeconds = max(0, playlist.currentTime - skipEvent.interval)
      playlist.emitEvent(.remoteBackward(interval: skipEvent.interval))
      playlist.seekTo(seconds: targetSeconds)
      return .success
    }

    remoteCommandCenter.nextTrackCommand.addTarget { [weak self] _ in
      guard let playlist = self?.activePlayable, playlist.supportsNextTrack else {
        return .commandFailed
      }
      playlist.emitEvent(.remoteNext)
      playlist.next()
      return .success
    }

    remoteCommandCenter.previousTrackCommand.addTarget { [weak self] _ in
      guard let playlist = self?.activePlayable, playlist.supportsPreviousTrack else {
        return .commandFailed
      }
      playlist.emitEvent(.remotePrevious)
      playlist.previous()
      return .success
    }

    remoteCommandCenter.likeCommand.addTarget { [weak self] _ in
      guard let playlist = self?.activePlayable else { return .commandFailed }
      playlist.emitEvent(.remoteFavorite)
      return .success
    }
  }

  private func applyRemoteCommandStates(options: RemoteControlConfig?) {
    let caps = options?.capabilities
    let hasPlayPause = caps?.contains(.playPause) ?? true
    let hasSeek = caps?.contains(.seek) ?? false
    let hasStop = caps?.contains(.stop) ?? false
    let wantsNext = caps?.contains(.next) ?? false
    let wantsPrev = caps?.contains(.previous) ?? false
    let hasNext = wantsNext && (activePlayable?.supportsNextTrack ?? false)
    let hasPrev = wantsPrev && (activePlayable?.supportsPreviousTrack ?? false)
    let hasForward = caps?.contains(.jumpForward) ?? false
    let hasBackward = caps?.contains(.jumpBackward) ?? false
    let hasFavorite = caps?.contains(.favorite) ?? false

    remoteCommandCenter.playCommand.isEnabled = hasPlayPause
    remoteCommandCenter.pauseCommand.isEnabled = hasPlayPause
    remoteCommandCenter.togglePlayPauseCommand.isEnabled = hasPlayPause
    remoteCommandCenter.stopCommand.isEnabled = hasStop
    remoteCommandCenter.changePlaybackPositionCommand.isEnabled = hasSeek && !isLiveStream

    let forwardInterval = max(0.1, options?.forwardInterval ?? 10.0)
    let backwardInterval = max(0.1, options?.backwardInterval ?? 10.0)
    remoteCommandCenter.skipForwardCommand.preferredIntervals = [NSNumber(value: forwardInterval)]
    remoteCommandCenter.skipBackwardCommand.preferredIntervals = [NSNumber(value: backwardInterval)]

    // Prefer Next/Previous when requested so the lock screen does not flip asymmetrically at queue bounds.
    remoteCommandCenter.skipForwardCommand.isEnabled = hasForward && !wantsNext && !isLiveStream
    remoteCommandCenter.skipBackwardCommand.isEnabled = hasBackward && !wantsPrev && !isLiveStream
    remoteCommandCenter.nextTrackCommand.isEnabled = hasNext
    remoteCommandCenter.previousTrackCommand.isEnabled = hasPrev
    // Surfaces on CarPlay, Apple Watch, and supported accessories; iOS Lock Screen generally hides likeCommand.
    remoteCommandCenter.likeCommand.isEnabled = hasFavorite
    remoteCommandCenter.likeCommand.isActive =
      activePlayable?.metadata?.isFavorite ?? activePlayable?.queueManager.getCurrentSource()?.isFavorite ?? false
  }

  private func disableRemoteCommands() {
    let commands: [MPRemoteCommand] = [
      remoteCommandCenter.playCommand,
      remoteCommandCenter.pauseCommand,
      remoteCommandCenter.togglePlayPauseCommand,
      remoteCommandCenter.stopCommand,
      remoteCommandCenter.changePlaybackPositionCommand,
      remoteCommandCenter.skipForwardCommand,
      remoteCommandCenter.skipBackwardCommand,
      remoteCommandCenter.nextTrackCommand,
      remoteCommandCenter.previousTrackCommand,
      remoteCommandCenter.likeCommand,
    ]
    for command in commands {
      command.isEnabled = false
    }
  }
}
