import Foundation

enum SleepTimerState: Equatable {
  case duration(endTimestamp: Double)
  case tracks(remainingTracks: Int)

  func toEventDictionary() -> [String: Any] {
    switch self {
    case .duration(let endTimestamp):
      return ["mode": SleepTimerMode.duration.rawValue, "endTimestamp": endTimestamp]
    case .tracks(let remainingTracks):
      return ["mode": SleepTimerMode.tracks.rawValue, "remainingTracks": remainingTracks]
    }
  }
}

enum TrackPlayerEvent {
  case playbackProgress(position: Double, bufferedPosition: Double, duration: Double)
  case playbackStateChanged(state: PlaybackStateValue)
  case isPlayingChanged(isPlaying: Bool)
  case playbackError(code: PlaybackErrorCode, message: String, trackIndex: Int)
  case repeatModeChanged(repeatMode: LoopMode)
  case shuffleModeChanged(isShuffleEnabled: Bool, playbackOrder: [Int])
  case volumeChanged(volume: Double)
  case playbackSpeedChanged(speed: Double)
  case playbackEnded(track: Int)
  case queueChanged(tracks: [AudioSource], playbackOrder: [Int], currentIndex: Int, reason: QueueChangedReason)
  case trackChanged(track: Int, reason: TrackChangedReason)
  case metadataChanged(metadata: Metadata)
  case icyMetadataReceived(record: IcyMetadataRecord)
  case sleepTimerChanged(timer: SleepTimerState?)
  case sleepTimerComplete(mode: SleepTimerMode)
  case autoplayTrackRequested(requestId: String, currentIndex: Int)
  case autoplayTrackChanged(track: AudioSource?)
  case trackSourceRequested(
    requestId: String,
    index: Int,
    reason: TrackSourceRequestReason,
    errorCode: PlaybackErrorCode? = nil,
    errorMessage: String? = nil
  )
  case remotePlay
  case remotePause
  case remoteNext
  case remotePrevious
  case remoteSeek(position: Double)
  case remoteForward(interval: Double)
  case remoteBackward(interval: Double)
  case remoteStop
  case remoteFavorite

  static let allEventNames: [String] = [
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
    "remoteStop",
    "remoteFavorite",
  ]

  var name: String {
    switch self {
    case .playbackProgress: return "playbackProgress"
    case .playbackStateChanged: return "playbackStateChanged"
    case .isPlayingChanged: return "isPlayingChanged"
    case .playbackError: return "playbackError"
    case .repeatModeChanged: return "repeatModeChanged"
    case .shuffleModeChanged: return "shuffleModeChanged"
    case .volumeChanged: return "volumeChanged"
    case .playbackSpeedChanged: return "playbackSpeedChanged"
    case .playbackEnded: return "playbackEnded"
    case .queueChanged: return "queueChanged"
    case .trackChanged: return "trackChanged"
    case .metadataChanged: return "metadataChanged"
    case .icyMetadataReceived: return "icyMetadataReceived"
    case .sleepTimerChanged: return "sleepTimerChanged"
    case .sleepTimerComplete: return "sleepTimerComplete"
    case .autoplayTrackRequested: return "autoplayTrackRequested"
    case .autoplayTrackChanged: return "autoplayTrackChanged"
    case .trackSourceRequested: return "trackSourceRequested"
    case .remotePlay: return "remotePlay"
    case .remotePause: return "remotePause"
    case .remoteNext: return "remoteNext"
    case .remotePrevious: return "remotePrevious"
    case .remoteSeek: return "remoteSeek"
    case .remoteForward: return "remoteForward"
    case .remoteBackward: return "remoteBackward"
    case .remoteStop: return "remoteStop"
    case .remoteFavorite: return "remoteFavorite"
    }
  }

  var payload: [String: Any] {
    switch self {
    case .playbackProgress(let position, let bufferedPosition, let duration):
      return ["position": position, "bufferedPosition": bufferedPosition, "duration": duration]
    case .playbackStateChanged(let state):
      return ["state": state.rawValue]
    case .isPlayingChanged(let isPlaying):
      return ["isPlaying": isPlaying]
    case .playbackError(let code, let message, let trackIndex):
      return ["code": code.rawValue, "message": message, "trackIndex": trackIndex]
    case .repeatModeChanged(let repeatMode):
      return ["repeatMode": repeatMode.rawValue]
    case .shuffleModeChanged(let isShuffleEnabled, let playbackOrder):
      return ["isShuffleEnabled": isShuffleEnabled, "playbackOrder": playbackOrder]
    case .volumeChanged(let volume):
      return ["volume": volume]
    case .playbackSpeedChanged(let speed):
      return ["speed": speed]
    case .playbackEnded(let track):
      return ["track": track]
    case .queueChanged(let tracks, let playbackOrder, let currentIndex, let reason):
      return [
        "tracks": tracks.map { $0.toEventDictionary() },
        "playbackOrder": playbackOrder,
        "currentIndex": currentIndex,
        "reason": reason.rawValue,
      ]
    case .trackChanged(let track, let reason):
      return ["track": track, "reason": reason.rawValue]
    case .metadataChanged(let metadata):
      return ["metadata": metadata.toEventDictionary()]
    case .icyMetadataReceived(let record):
      return record.toEventDictionary()
    case .sleepTimerChanged(let timer):
      return ["timer": timer?.toEventDictionary() ?? NSNull()]
    case .sleepTimerComplete(let mode):
      return ["mode": mode.rawValue]
    case .autoplayTrackRequested(let requestId, let currentIndex):
      return ["requestId": requestId, "currentIndex": currentIndex]
    case .autoplayTrackChanged(let track):
      return ["track": track?.toEventDictionary() ?? NSNull()]
    case .trackSourceRequested(let requestId, let index, let reason, let errorCode, let errorMessage):
      var dict: [String: Any] = [
        "requestId": requestId,
        "index": index,
        "reason": reason.rawValue,
      ]
      if errorCode != nil || errorMessage != nil {
        dict["error"] = [
          "code": (errorCode ?? .unknown).rawValue,
          "message": errorMessage ?? "Playback failed",
          "trackIndex": index,
        ]
      }
      return dict
    case .remotePlay, .remotePause, .remoteNext, .remotePrevious, .remoteStop, .remoteFavorite:
      return [:]
    case .remoteSeek(let position):
      return ["position": position]
    case .remoteForward(let interval):
      return ["interval": interval]
    case .remoteBackward(let interval):
      return ["interval": interval]
    }
  }
}
