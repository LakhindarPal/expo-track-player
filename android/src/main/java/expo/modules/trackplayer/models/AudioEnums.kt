package expo.modules.trackplayer.models

import expo.modules.kotlin.types.Enumerable

enum class AudioContentType(val value: String) : Enumerable {
    MUSIC("music"),
    SPEECH("speech"),
}

enum class AudioMixingMode(val value: String) : Enumerable {
    EXCLUSIVE("exclusive"),
    MIX("mix"),
}

enum class RemoteCommandType(val value: String) : Enumerable {
    PLAY_PAUSE("play-pause"),
    NEXT("next"),
    PREVIOUS("previous"),
    STOP("stop"),
    SEEK("seek"),
    JUMP_FORWARD("jump-forward"),
    JUMP_BACKWARD("jump-backward"),
    FAVORITE("favorite"),
}

internal enum class PlaybackStateValue(val value: String) {
    IDLE("idle"),
    READY("ready"),
    BUFFERING("buffering"),
    ENDED("ended"),
    ERROR("error"),
}

internal enum class TrackChangedReason(val value: String) {
    COMPLETED("completed"),
    SKIPPED_NEXT("skipped-next"),
    SKIPPED_PREVIOUS("skipped-previous"),
    SKIPPED_TO("skipped-to"),
    REMOVED("removed"),
    REPLACED("replaced"),
    MOVED("moved"),
    REPEATED("repeated"),
    AUTOPLAY("autoplay"),
}

internal enum class QueueChangedReason(val value: String) {
    ADD("add"),
    INSERT("insert"),
    REMOVE("remove"),
    REPLACE("replace"),
    CLEAR("clear"),
    MOVE("move"),
    RESHUFFLE("reshuffle"),
    AUTOPLAY("autoplay"),
}

internal enum class PlaybackErrorCode(val value: String) {
    NETWORK("network"),
    DECODING("decoding"),
    TIMEOUT("timeout"),
    UNKNOWN("unknown"),
}

internal enum class TrackSourceRequestReason(val value: String) {
    MISSING("missing"),
    EXPIRED("expired"),
    ERROR("error"),
}

internal enum class SleepTimerMode(val value: String) {
    DURATION("duration"),
    TRACKS("tracks"),
}
