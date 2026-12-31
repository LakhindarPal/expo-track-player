import ExpoModulesCore

enum AudioContentType: String, Enumerable {
  case music
  case speech
}

enum AudioMixingMode: String, Enumerable {
  case exclusive
  case mix
}

enum RemoteCommandType: String, Enumerable {
  case playPause = "play-pause"
  case next
  case previous
  case stop
  case seek
  case jumpForward = "jump-forward"
  case jumpBackward = "jump-backward"
  case favorite
}

enum PlaybackStateValue: String {
  case idle
  case ready
  case buffering
  case ended
  case error
}

enum TrackChangedReason: String {
  case completed
  case skippedNext = "skipped-next"
  case skippedPrevious = "skipped-previous"
  case skippedTo = "skipped-to"
  case removed
  case replaced
  case moved
  case repeated
  case autoplay
}

enum QueueChangedReason: String {
  case add
  case insert
  case remove
  case replace
  case clear
  case move
  case reshuffle
  case autoplay
}

enum PlaybackErrorCode: String {
  case network
  case decoding
  case timeout
  case unknown
}

enum TrackSourceRequestReason: String {
  case missing
  case expired
  case error
}

enum SleepTimerMode: String {
  case duration
  case tracks
}
