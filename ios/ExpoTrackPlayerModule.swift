import AVFoundation
import ExpoModulesCore

public class ExpoTrackPlayerModule: Module {
  var singletonPlaylist: AudioPlaylist? = nil
  var audioMixing: AudioMixingMode = .exclusive
  var interruptedPlayers = Set<String>()
  var playerVolumes = [String: Float]()

  public func definition() -> ModuleDefinition {
    Name("ExpoTrackPlayer")

    OnCreate {
      setupInterruptionHandling()
    }

    OnDestroy {
      singletonPlaylist?.destroy()
      singletonPlaylist = nil
      NotificationCenter.default.removeObserver(self)
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    View(ExpoAirPlayButton.self)

    Events(TrackPlayerEvent.allEventNames)

    AsyncFunction("setup") { (options: SetupOptions?, promise: Promise) in
      DispatchQueue.main.async {
        if self.singletonPlaylist == nil {
          let mixing = options?.audioMixing ?? .exclusive
          self.audioMixing = mixing

          let session = AVAudioSession.sharedInstance()
          let mode: AVAudioSession.Mode = (options?.contentType == .speech) ? .spokenAudio : .default
          let categoryOptions: AVAudioSession.CategoryOptions = (mixing == .mix) ? [.mixWithOthers] : []
          try? session.setCategory(.playback, mode: mode, options: categoryOptions)

          let avQueuePlayer = AVQueuePlayer(items: [])
          let playlist = AudioPlaylist(
            player: avQueuePlayer,
            intervalMs: 500.0,
            options: options,
            emitEvent: { [weak self] event in
              self?.sendEvent(event.name, event.payload)
            }
          )
          self.singletonPlaylist = playlist

          #if os(iOS) && canImport(CarPlay)
          CarPlayManager.shared.onPlaySiblingsRequest = { [weak self] tracks, startIndex in
            guard let playlist = self?.singletonPlaylist else { return }
            var options = SetQueueOptions()
            options.startIndex = startIndex
            options.startPlaying = true
            playlist.setQueue(tracks, options: options)
          }
          #endif
        }
        promise.resolve()
      }
    }

    Function("play") { self.onPlaylist { $0.play() } }
    Function("pause") { self.onPlaylist { $0.pause() } }
    Function("stop") { self.onPlaylist { $0.stop() } }
    Function("next") { self.onPlaylist { $0.next() } }
    Function("previous") { self.onPlaylist { $0.previous() } }
    Function("skipTo") { (index: Int) in self.onPlaylist { $0.skipTo(index: index) } }

    AsyncFunction("seekTo") { (seconds: Double) in
      await self.singletonPlaylist?.seekTo(seconds: seconds)
    }

    Function("addTrack") { (source: AudioSource) in self.onPlaylist { $0.addTracks([source]) } }
    Function("addTracks") { (sources: [AudioSource]) in self.onPlaylist { $0.addTracks(sources) } }
    Function("insertTrack") { (index: Int, source: AudioSource) in
      self.onPlaylist { $0.insertTracks([source], at: max(0, index)) }
    }
    Function("insertTracks") { (index: Int, sources: [AudioSource]) in
      self.onPlaylist { $0.insertTracks(sources, at: max(0, index)) }
    }
    Function("removeTrack") { (index: Int) in
      self.onPlaylist { $0.removeTracks(from: index, to: index + 1) }
    }
    Function("removeTracks") { (fromIndex: Int, toIndex: Int) in
      self.onPlaylist { $0.removeTracks(from: fromIndex, to: toIndex) }
    }
    Function("replaceTrack") { (index: Int, source: AudioSource) in
      self.onPlaylist { $0.replaceTracks(from: index, to: index + 1, with: [source]) }
    }
    Function("replaceTracks") { (fromIndex: Int, toIndex: Int, sources: [AudioSource]) in
      self.onPlaylist { $0.replaceTracks(from: fromIndex, to: toIndex, with: sources) }
    }
    Function("moveTrack") { (fromIndex: Int, toIndex: Int) in
      self.onPlaylist { $0.move(from: fromIndex, to: toIndex) }
    }
    Function("reshuffle") { (order: [Int]?) in self.onPlaylist { $0.reshuffle(order: order) } }
    Function("setQueue") { (sources: [AudioSource], options: SetQueueOptions?) in
      self.onPlaylist { $0.setQueue(sources, options: options) }
    }
    Function("clearQueue") { self.onPlaylist { $0.clear() } }
    Function("setVolume") { (volume: Float) in self.onPlaylist { $0.volume = volume } }
    Function("setPlaybackSpeed") { (rate: Float) in self.onPlaylist { $0.setPlaybackRate(rate) } }
    Function("setRepeatMode") { (mode: LoopMode) in self.onPlaylist { $0.setLoopMode(mode) } }
    Function("setShuffleMode") { (enabled: Bool) in self.onPlaylist { $0.setShuffleMode(enabled) } }

    Function("setRemoteControls") { (options: RemoteControlConfig) in
      self.onPlaylist { playlist in
        playlist.setActiveForLockScreen(true, metadata: playlist.metadata, options: options)
      }
    }

    Function("updateMetadata") { (metadata: Metadata) in
      self.onPlaylist { playlist in
        playlist.metadata = metadata
        if playlist.isActiveForLockScreen {
          MediaController.shared.refreshActivePlayable(playlist, options: playlist.remoteControlConfig)
        }
        playlist.emitMetadataChanged(metadata)
      }
    }

    Function("setBrowseTree") { (tree: [BrowseNodeRecord]) in
      #if os(iOS) && canImport(CarPlay)
      CarPlayManager.shared.setBrowseTree(tree: tree)
      #endif
    }

    Function("setSleepTimer") { (duration: Double) in self.onPlaylist { $0.setSleepTimer(duration) } }
    Function("setSleepTimerTracks") { (count: Int) in
      self.onPlaylist { $0.setSleepTimerTracks(count) }
    }
    Function("clearSleepTimer") { self.onPlaylist { $0.clearSleepTimer() } }

    Function("setAutoplayTrack") { (requestId: String, source: AudioSource?) in
      self.onPlaylist { $0.setAutoplayTrack(requestId: requestId, source: source) }
    }
    Function("setTrackSourceListenerEnabled") { (enabled: Bool) in
      self.onPlaylist { $0.setTrackSourceListenerEnabled(enabled) }
    }
    Function("resolveTrackSource") { (requestId: String, patch: TrackSourcePatch?) in
      self.onPlaylist { $0.resolveTrackSource(requestId: requestId, patch: patch) }
    }
  }

  private func onPlaylist(_ action: @escaping (AudioPlaylist) -> Void) {
    DispatchQueue.main.async {
      guard let playlist = self.singletonPlaylist else { return }
      action(playlist)
    }
  }
}
