import AVFoundation
import ExpoModulesCore

extension ExpoTrackPlayerModule {
  func setupInterruptionHandling() {
    let session = AVAudioSession.sharedInstance()
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleAudioSessionInterruption(_:)),
      name: AVAudioSession.interruptionNotification,
      object: session
    )
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleAudioSessionRouteChange(_:)),
      name: AVAudioSession.routeChangeNotification,
      object: session
    )
    #if os(iOS)
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleMediaServicesReset(_:)),
      name: AVAudioSession.mediaServicesWereResetNotification,
      object: session
    )
    #endif
  }

  @objc func handleAudioSessionInterruption(_ notification: Notification) {
    guard let userInfo = notification.userInfo,
          let interruptionTypeRaw = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
          let interruptionType = AVAudioSession.InterruptionType(rawValue: interruptionTypeRaw) else {
      return
    }

    switch interruptionType {
    case .began:
      handleInterruptionBegan()
    case .ended:
      let optionsRaw = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
      handleInterruptionEnded(with: AVAudioSession.InterruptionOptions(rawValue: optionsRaw))
    @unknown default:
      break
    }
  }

  func handleInterruptionBegan() {
    interruptedPlayers.removeAll()
    playerVolumes.removeAll()

    guard let playlist = singletonPlaylist, playlist.isPlaying else { return }
    interruptedPlayers.insert("playlist")
    if audioMixing == "mix" {
      playerVolumes["playlist"] = playlist.volume
      playlist.volume *= 0.5
    } else {
      playlist.pause()
    }
  }

  func handleInterruptionEnded(with options: AVAudioSession.InterruptionOptions) {
    do {
      try AVAudioSession.sharedInstance().setActive(true)
      if options.contains(.shouldResume) {
        resumeInterruptedPlayers()
      }
    } catch {
      // Session reactivation can fail if another higher-priority session owns audio.
    }
  }

  @objc func handleAudioSessionRouteChange(_ notification: Notification) {
    guard let userInfo = notification.userInfo,
          let reasonRaw = userInfo[AVAudioSessionRouteChangeReasonKey] as? UInt,
          let reason = AVAudioSession.RouteChangeReason(rawValue: reasonRaw) else {
      return
    }

    if reason == .oldDeviceUnavailable,
       let playlist = singletonPlaylist,
       playlist.pauseOnDisconnect {
      playlist.pause()
    }
  }

  #if os(iOS)
  @objc func handleMediaServicesReset(_ notification: Notification) {
    try? AVAudioSession.sharedInstance().setActive(true)
    if let playlist = singletonPlaylist {
      playlist.wasPlaying = playlist.isPlaying
      playlist.handleMediaServicesReset()
    }
  }
  #endif

  func resumeInterruptedPlayers() {
    if let playlist = singletonPlaylist, interruptedPlayers.contains("playlist") {
      if let originalVolume = playerVolumes["playlist"] {
        playlist.volume = originalVolume
      } else {
        playlist.resumePlayback()
      }
    }
    interruptedPlayers.removeAll()
    playerVolumes.removeAll()
  }
}
