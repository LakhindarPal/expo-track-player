import MediaPlayer
import AVFoundation
import ExpoModulesCore

protocol LockScreenPlayable: AnyObject {
  var id: String { get }
  var isActiveForLockScreen: Bool { get set }
  var metadata: Metadata? { get set }
  var lockScreenPlayer: AVPlayer { get }
  var duration: Double { get }
  var currentTime: Double { get }
  var isPlaying: Bool { get }
  var currentRate: Float { get }
  var isLive: Bool { get }
  var supportsNextTrack: Bool { get }
  var supportsPreviousTrack: Bool { get }

  func play(at rate: Float)
  func pause()
  func stop()
  func nextTrack()
  func previousTrack()
  func emitRemoteEvent(_ event: String, payload: [String: Any]?)
}

extension LockScreenPlayable {
  var supportsNextTrack: Bool { false }
  var supportsPreviousTrack: Bool { false }
  func stop() { pause() }
  func nextTrack() {}
  func previousTrack() {}
  func emitRemoteEvent(_ event: String, payload: [String: Any]?) {}
}

class MediaController {
  static let shared = MediaController()

  private weak var activePlayable: (any LockScreenPlayable)?
  private let remoteCommandCenter = MPRemoteCommandCenter.shared()
  private let nowPlayingInfoCenter = MPNowPlayingInfoCenter.default()
  private var hasRegisteredTargets = false

  private var currentArtworkUrl: URL?
  private var cachedArtwork: MPMediaItemArtwork?
  private var artworkLoadToken: UUID?
  private var currentArtworkItemIdentifier: ObjectIdentifier?
  private var isLiveStream = false
  private var currentOptions: RemoteControlConfig?

  func setActivePlayable(_ playable: (any LockScreenPlayable)?, options: RemoteControlConfig? = nil) {
    performOnMain {
      self.setActivePlayableOnMain(playable, options: options)
    }
  }

  func updateNowPlayingInfo(for playable: any LockScreenPlayable) {
    performOnMain {
      self.updateNowPlayingInfoOnMain(for: playable)
    }
  }

  func refreshActivePlayable(_ playable: any LockScreenPlayable, options: RemoteControlConfig?) {
    performOnMain {
      guard playable.id == self.activePlayable?.id else { return }
      self.isLiveStream = options?.isLiveStream ?? playable.isLive
      self.currentOptions = options
      self.applyRemoteCommandStates(options: options)
      self.updateNowPlayingInfoOnMain(for: playable)
    }
  }

  private func setActivePlayableOnMain(_ playable: (any LockScreenPlayable)?, options: RemoteControlConfig? = nil) {
    if let previous = activePlayable, previous.id != playable?.id {
      previous.isActiveForLockScreen = false
      resetArtworkState()
      currentArtworkItemIdentifier = nil
    }

    activePlayable = playable
    currentOptions = options
    playable?.isActiveForLockScreen = true
    isLiveStream = options?.isLiveStream ?? playable?.isLive ?? false

    if let playable {
      registerRemoteCommandTargetsOnce()
      applyRemoteCommandStates(options: options)
      updateNowPlayingInfoOnMain(for: playable)
    } else {
      disableRemoteCommands()
      clearNowPlayingInfoOnMain()
    }
  }

  private func updateNowPlayingInfoOnMain(for playable: any LockScreenPlayable) {
    guard playable.id == activePlayable?.id else { return }

    let nextArtworkItemIdentifier = playable.lockScreenPlayer.currentItem.map { ObjectIdentifier($0) }
    if currentArtworkItemIdentifier != nextArtworkItemIdentifier {
      resetArtworkState()
      currentArtworkItemIdentifier = nextArtworkItemIdentifier
    }

    var nowPlayingInfo = nowPlayingInfoCenter.nowPlayingInfo ?? [String: Any]()
    applyPlaybackInfo(&nowPlayingInfo, for: playable)

    if let userMetadata = playable.metadata {
      applyUserMetadata(&nowPlayingInfo, from: userMetadata)
      applyArtwork(&nowPlayingInfo, from: userMetadata, for: playable, currentItemIdentifier: nextArtworkItemIdentifier)
    } else {
      resetArtworkState()
      nowPlayingInfo.removeValue(forKey: MPMediaItemPropertyArtwork)
      loadAssetMetadataIfNeeded(for: playable, currentItemIdentifier: nextArtworkItemIdentifier)
    }

    nowPlayingInfoCenter.nowPlayingInfo = nowPlayingInfo
  }

  private func applyPlaybackInfo(_ info: inout [String: Any], for playable: any LockScreenPlayable) {
    if isLiveStream {
      info[MPNowPlayingInfoPropertyIsLiveStream] = true
      info.removeValue(forKey: MPMediaItemPropertyPlaybackDuration)
      info.removeValue(forKey: MPNowPlayingInfoPropertyElapsedPlaybackTime)
    } else {
      info[MPMediaItemPropertyPlaybackDuration] = playable.duration
      info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = playable.currentTime
    }
    info[MPNowPlayingInfoPropertyPlaybackRate] = playable.isPlaying ? playable.lockScreenPlayer.rate : 0.0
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
    for playable: any LockScreenPlayable,
    currentItemIdentifier: ObjectIdentifier?
  ) {
    guard let asset = playable.lockScreenPlayer.currentItem?.asset as? AVURLAsset else { return }
    Task {
      let items = (try? await asset.load(.commonMetadata)) ?? []
      var title: String?
      var artist: String?
      var album: String?
      var artwork: MPMediaItemArtwork?

      for item in items {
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

      self.performOnMain {
        guard self.activePlayable?.id == playable.id,
              self.currentArtworkItemIdentifier == currentItemIdentifier,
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
    for playable: any LockScreenPlayable,
    currentItemIdentifier: ObjectIdentifier?
  ) {
    guard let artworkString = metadata.artwork, !artworkString.isEmpty,
          let artworkUrl = URL(string: artworkString) else {
      resetArtworkState()
      info.removeValue(forKey: MPMediaItemPropertyArtwork)
      return
    }

    if currentArtworkUrl != artworkUrl {
      currentArtworkUrl = artworkUrl
      cachedArtwork = nil
      artworkLoadToken = nil
    }

    if let cachedArtwork {
      info[MPMediaItemPropertyArtwork] = cachedArtwork
      return
    }

    guard artworkLoadToken == nil else { return }

    let loadToken = UUID()
    artworkLoadToken = loadToken

    loadArtworkFromURL(url: artworkUrl) { [weak self] artwork in
      guard let self, self.artworkLoadToken == loadToken else { return }
      self.artworkLoadToken = nil

      guard self.activePlayable?.id == playable.id,
            self.currentArtworkUrl == artworkUrl,
            self.currentArtworkItemIdentifier == currentItemIdentifier,
            let artwork else {
        return
      }

      self.cachedArtwork = artwork
      var latestInfo = self.nowPlayingInfoCenter.nowPlayingInfo ?? [String: Any]()
      latestInfo[MPMediaItemPropertyArtwork] = artwork
      self.nowPlayingInfoCenter.nowPlayingInfo = latestInfo
    }
  }

  private func clearNowPlayingInfoOnMain() {
    nowPlayingInfoCenter.nowPlayingInfo = nil
    activePlayable = nil
    currentOptions = nil
    isLiveStream = false
    resetArtworkState()
    currentArtworkItemIdentifier = nil
  }

  private func performOnMain(_ operation: @escaping () -> Void) {
    if Thread.isMainThread {
      operation()
    } else {
      DispatchQueue.main.async(execute: operation)
    }
  }

  private func resetArtworkState() {
    currentArtworkUrl = nil
    cachedArtwork = nil
    artworkLoadToken = nil
  }

  private func loadArtworkFromURL(url: URL, completion: @escaping (MPMediaItemArtwork?) -> Void) {
    URLSession.shared.dataTask(with: url) { data, _, error in
      #if canImport(UIKit)
      guard error == nil, let data, let image = UIImage(data: data) else {
        self.performOnMain { completion(nil) }
        return
      }
      let artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
      self.performOnMain { completion(artwork) }
      #else
      self.performOnMain { completion(nil) }
      #endif
    }.resume()
  }

  /// Registers all MPRemoteCommandCenter targets exactly once per lifetime (RNTP v5 #2664 fix).
  /// Subsequent configuration changes only mutate `isEnabled` / `preferredIntervals`.
  private func registerRemoteCommandTargetsOnce() {
    guard !hasRegisteredTargets else { return }
    hasRegisteredTargets = true

    remoteCommandCenter.playCommand.addTarget { [weak self] _ in
      guard let playable = self?.activePlayable else { return .commandFailed }
      playable.emitRemoteEvent("remotePlay", payload: nil)
      playable.play(at: playable.currentRate > 0 ? playable.currentRate : 1.0)
      return .success
    }

    remoteCommandCenter.pauseCommand.addTarget { [weak self] _ in
      guard let playable = self?.activePlayable else { return .commandFailed }
      playable.emitRemoteEvent("remotePause", payload: nil)
      playable.pause()
      return .success
    }

    remoteCommandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let playable = self?.activePlayable else { return .commandFailed }
      if playable.isPlaying {
        playable.emitRemoteEvent("remotePause", payload: nil)
        playable.pause()
      } else {
        playable.emitRemoteEvent("remotePlay", payload: nil)
        playable.play(at: playable.currentRate > 0 ? playable.currentRate : 1.0)
      }
      return .success
    }

    remoteCommandCenter.stopCommand.addTarget { [weak self] _ in
      guard let playable = self?.activePlayable else { return .commandFailed }
      playable.emitRemoteEvent("remoteStop", payload: nil)
      playable.stop()
      return .success
    }

    remoteCommandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let playable = self?.activePlayable,
            let positionEvent = event as? MPChangePlaybackPositionCommandEvent else {
        return .commandFailed
      }
      let seekTime = CMTime(seconds: max(0, positionEvent.positionTime), preferredTimescale: 1000)
      playable.emitRemoteEvent("remoteSeek", payload: ["position": max(0, positionEvent.positionTime)])
      playable.lockScreenPlayer.seek(to: seekTime, toleranceBefore: .zero, toleranceAfter: .zero)
      return .success
    }

    remoteCommandCenter.skipForwardCommand.addTarget { [weak self] event in
      guard let playable = self?.activePlayable,
            let skipEvent = event as? MPSkipIntervalCommandEvent else {
        return .commandFailed
      }
      let currentTime = playable.lockScreenPlayer.currentTime()
      let seekTime = currentTime + CMTime(seconds: skipEvent.interval, preferredTimescale: 1000)
      playable.emitRemoteEvent("remoteForward", payload: ["interval": skipEvent.interval])
      playable.lockScreenPlayer.seek(to: seekTime, toleranceBefore: .zero, toleranceAfter: .zero)
      return .success
    }

    remoteCommandCenter.skipBackwardCommand.addTarget { [weak self] event in
      guard let playable = self?.activePlayable,
            let skipEvent = event as? MPSkipIntervalCommandEvent else {
        return .commandFailed
      }
      let currentTime = playable.lockScreenPlayer.currentTime()
      let targetSeconds = max(0, currentTime.seconds - skipEvent.interval)
      let seekTime = CMTime(seconds: targetSeconds, preferredTimescale: 1000)
      playable.emitRemoteEvent("remoteBackward", payload: ["interval": skipEvent.interval])
      playable.lockScreenPlayer.seek(to: seekTime, toleranceBefore: .zero, toleranceAfter: .zero)
      return .success
    }

    remoteCommandCenter.nextTrackCommand.addTarget { [weak self] _ in
      guard let playable = self?.activePlayable, playable.supportsNextTrack else {
        return .commandFailed
      }
      playable.emitRemoteEvent("remoteNext", payload: nil)
      playable.nextTrack()
      return .success
    }

    remoteCommandCenter.previousTrackCommand.addTarget { [weak self] _ in
      guard let playable = self?.activePlayable, playable.supportsPreviousTrack else {
        return .commandFailed
      }
      playable.emitRemoteEvent("remotePrevious", payload: nil)
      playable.previousTrack()
      return .success
    }
  }

  private func applyRemoteCommandStates(options: RemoteControlConfig?) {
    let caps = options?.capabilities ?? []
    let hasPlayPause = caps.isEmpty || caps.contains("play-pause")
    let hasSeek = caps.contains("seek")
    let hasStop = caps.contains("stop")
    let hasNext = caps.contains("next") && (activePlayable?.supportsNextTrack ?? false)
    let hasPrev = caps.contains("previous") && (activePlayable?.supportsPreviousTrack ?? false)
    let hasForward = caps.contains("jump-forward")
    let hasBackward = caps.contains("jump-backward")

    remoteCommandCenter.playCommand.isEnabled = hasPlayPause
    remoteCommandCenter.pauseCommand.isEnabled = hasPlayPause
    remoteCommandCenter.togglePlayPauseCommand.isEnabled = hasPlayPause
    remoteCommandCenter.stopCommand.isEnabled = hasStop
    remoteCommandCenter.changePlaybackPositionCommand.isEnabled = hasSeek && !isLiveStream

    let forwardInterval = max(0.1, options?.forwardInterval ?? 10.0)
    let backwardInterval = max(0.1, options?.backwardInterval ?? 10.0)
    remoteCommandCenter.skipForwardCommand.preferredIntervals = [NSNumber(value: forwardInterval)]
    remoteCommandCenter.skipBackwardCommand.preferredIntervals = [NSNumber(value: backwardInterval)]

    // Avoid lock-screen conflict where skip & next/prev compete for the same slot.
    remoteCommandCenter.skipForwardCommand.isEnabled = hasForward && !hasNext
    remoteCommandCenter.skipBackwardCommand.isEnabled = hasBackward && !hasPrev
    remoteCommandCenter.nextTrackCommand.isEnabled = hasNext
    remoteCommandCenter.previousTrackCommand.isEnabled = hasPrev
  }

  private func disableRemoteCommands() {
    remoteCommandCenter.playCommand.isEnabled = false
    remoteCommandCenter.pauseCommand.isEnabled = false
    remoteCommandCenter.togglePlayPauseCommand.isEnabled = false
    remoteCommandCenter.stopCommand.isEnabled = false
    remoteCommandCenter.changePlaybackPositionCommand.isEnabled = false
    remoteCommandCenter.skipForwardCommand.isEnabled = false
    remoteCommandCenter.skipBackwardCommand.isEnabled = false
    remoteCommandCenter.nextTrackCommand.isEnabled = false
    remoteCommandCenter.previousTrackCommand.isEnabled = false
  }
}
