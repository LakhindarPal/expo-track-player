import AVFoundation

extension ExpoTrackPlayerModule {
  func setupInterruptionHandling() {
    let center = NotificationCenter.default
    let session = AVAudioSession.sharedInstance()
    notificationTokens.append(
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: .main) { [weak self] notification in
        self?.handleAudioSessionInterruption(notification)
      }
    )
    notificationTokens.append(
      center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: .main) { [weak self] notification in
        self?.handleAudioSessionRouteChange(notification)
      }
    )
    #if os(iOS)
    notificationTokens.append(
      center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: .main) { [weak self] _ in
        self?.handleMediaServicesReset()
      }
    )
    #endif
  }

  func handleAudioSessionInterruption(_ notification: Notification) {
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
    wasInterrupted = false
    preInterruptionVolume = nil

    guard let playlist = singletonPlaylist, playlist.shouldPreservePlayback else { return }
    wasInterrupted = true
    if audioMixing == .mix {
      preInterruptionVolume = playlist.volume
      playlist.setTransientDuckVolume(playlist.volume * 0.5)
    } else {
      playlist.pause()
    }
  }

  func handleInterruptionEnded(with options: AVAudioSession.InterruptionOptions) {
    let hadInterrupted = wasInterrupted
    let originalVolume = preInterruptionVolume
    wasInterrupted = false
    preInterruptionVolume = nil

    guard let playlist = singletonPlaylist, hadInterrupted else { return }
    if let originalVolume {
      playlist.setTransientDuckVolume(originalVolume)
    } else if options.contains(.shouldResume) {
      do {
        try AVAudioSession.sharedInstance().setActive(true)
        playlist.resumePlayback()
      } catch {
        // Session reactivation can fail if another higher-priority session owns audio.
      }
    }
  }

  func handleAudioSessionRouteChange(_ notification: Notification) {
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
  func handleMediaServicesReset() {
    configureAudioSession()
    try? AVAudioSession.sharedInstance().setActive(true)
    if let playlist = singletonPlaylist {
      playlist.wasPlaying = playlist.shouldPreservePlayback
      playlist.handleMediaServicesReset()
    }
  }
  #endif
}
