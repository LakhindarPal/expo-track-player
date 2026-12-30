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

    Events(
      "playbackProgress",
      "playbackStateChanged",
      "isPlayingChanged",
      "playbackError",
      "repeatModeChanged",
      "shuffleModeChanged",
      "volumeChanged",
      "playbackSpeedChanged",
      "playbackEnded",
      "queueChanged",
      "trackChanged",
      "metadataChanged",
      "icyMetadataReceived",
      "sleepTimerChanged",
      "sleepTimerComplete",
      "autoplayTrackRequested",
      "autoplayTrackChanged",
      "trackSourceRequested",
      "remotePlay",
      "remotePause",
      "remoteNext",
      "remotePrevious",
      "remoteSeek",
      "remoteForward",
      "remoteBackward",
      "remoteStop"
    )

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

    Function("play") {
      DispatchQueue.main.async { self.singletonPlaylist?.play() }
    }

    Function("pause") {
      DispatchQueue.main.async { self.singletonPlaylist?.pause() }
    }

    Function("stop") {
      DispatchQueue.main.async { self.singletonPlaylist?.stop() }
    }

    Function("next") {
      DispatchQueue.main.async { self.singletonPlaylist?.next() }
    }

    Function("previous") {
      DispatchQueue.main.async { self.singletonPlaylist?.previous() }
    }

    Function("skipTo") { (index: Int) in
      DispatchQueue.main.async { self.singletonPlaylist?.skipTo(index: index) }
    }

    AsyncFunction("seekTo") { (seconds: Double) in
      await self.singletonPlaylist?.seekTo(seconds: seconds)
    }

    Function("addTrack") { (source: AudioSource) in
      DispatchQueue.main.async { self.singletonPlaylist?.addTracks([source]) }
    }

    Function("addTracks") { (sources: [AudioSource]) in
      DispatchQueue.main.async { self.singletonPlaylist?.addTracks(sources) }
    }

    Function("insertTrack") { (index: Int, source: AudioSource) in
      DispatchQueue.main.async { self.singletonPlaylist?.insertTracks([source], at: max(0, index)) }
    }

    Function("insertTracks") { (index: Int, sources: [AudioSource]) in
      DispatchQueue.main.async { self.singletonPlaylist?.insertTracks(sources, at: max(0, index)) }
    }

    Function("removeTrack") { (index: Int) in
      DispatchQueue.main.async { self.singletonPlaylist?.removeTracks(from: index, to: index + 1) }
    }

    Function("removeTracks") { (fromIndex: Int, toIndex: Int) in
      DispatchQueue.main.async { self.singletonPlaylist?.removeTracks(from: fromIndex, to: toIndex) }
    }

    Function("replaceTrack") { (index: Int, source: AudioSource) in
      DispatchQueue.main.async { self.singletonPlaylist?.replaceTracks(from: index, to: index + 1, with: [source]) }
    }

    Function("replaceTracks") { (fromIndex: Int, toIndex: Int, sources: [AudioSource]) in
      DispatchQueue.main.async { self.singletonPlaylist?.replaceTracks(from: fromIndex, to: toIndex, with: sources) }
    }

    Function("moveTrack") { (fromIndex: Int, toIndex: Int) in
      DispatchQueue.main.async { self.singletonPlaylist?.move(from: fromIndex, to: toIndex) }
    }

    Function("reshuffle") { (order: [Int]?) in
      DispatchQueue.main.async { self.singletonPlaylist?.reshuffle(order: order) }
    }

    Function("setQueue") { (sources: [AudioSource], options: SetQueueOptions?) in
      DispatchQueue.main.async { self.singletonPlaylist?.setQueue(sources, options: options) }
    }

    Function("clearQueue") {
      DispatchQueue.main.async { self.singletonPlaylist?.clear() }
    }

    Function("setVolume") { (volume: Float) in
      DispatchQueue.main.async { self.singletonPlaylist?.volume = volume }
    }

    Function("setPlaybackSpeed") { (rate: Float) in
      DispatchQueue.main.async { self.singletonPlaylist?.setPlaybackRate(rate) }
    }

    Function("setRepeatMode") { (mode: LoopMode) in
      DispatchQueue.main.async { self.singletonPlaylist?.setLoopMode(mode) }
    }

    Function("setShuffleMode") { (enabled: Bool) in
      DispatchQueue.main.async { self.singletonPlaylist?.setShuffleMode(enabled) }
    }

    Function("setRemoteControls") { (options: RemoteControlConfig) in
      DispatchQueue.main.async {
        self.singletonPlaylist?.setActiveForLockScreen(
          true,
          metadata: self.singletonPlaylist?.metadata,
          options: options
        )
      }
    }

    Function("updateMetadata") { (metadata: Metadata) in
      DispatchQueue.main.async {
        guard let playlist = self.singletonPlaylist else { return }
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

    Function("setSleepTimer") { (duration: Double) in
      DispatchQueue.main.async { self.singletonPlaylist?.setSleepTimer(duration) }
    }

    Function("setSleepTimerTracks") { (count: Int) in
      DispatchQueue.main.async { self.singletonPlaylist?.setSleepTimerTracks(count) }
    }

    Function("clearSleepTimer") {
      DispatchQueue.main.async { self.singletonPlaylist?.clearSleepTimer() }
    }

    Function("setAutoplayTrack") { (requestId: String, source: AudioSource?) in
      DispatchQueue.main.async {
        self.singletonPlaylist?.setAutoplayTrack(requestId: requestId, source: source)
      }
    }

    Function("setTrackSourceListenerEnabled") { (enabled: Bool) in
      DispatchQueue.main.async {
        self.singletonPlaylist?.setTrackSourceListenerEnabled(enabled)
      }
    }

    Function("resolveTrackSource") { (requestId: String, patch: TrackSourcePatch?) in
      DispatchQueue.main.async {
        self.singletonPlaylist?.resolveTrackSource(requestId: requestId, patch: patch)
      }
    }
  }
}
