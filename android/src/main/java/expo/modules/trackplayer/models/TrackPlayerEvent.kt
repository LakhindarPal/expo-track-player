package expo.modules.trackplayer.models

internal sealed class SleepTimerState {
    data class Duration(val endTimestamp: Double) : SleepTimerState() {
        override fun toEventMap(): Map<String, Any> =
            mapOf("mode" to SleepTimerMode.DURATION.value, "endTimestamp" to endTimestamp)
    }

    data class Tracks(val remainingTracks: Int) : SleepTimerState() {
        override fun toEventMap(): Map<String, Any> =
            mapOf("mode" to SleepTimerMode.TRACKS.value, "remainingTracks" to remainingTracks)
    }

    abstract fun toEventMap(): Map<String, Any>
}

internal sealed interface RemotePlayerEvent {
    val asTrackPlayerEvent: TrackPlayerEvent
}

internal sealed class TrackPlayerEvent(val eventName: String) {
    abstract fun toPayload(): Map<String, Any?>

    data class PlaybackProgress(
        val position: Double,
        val bufferedPosition: Double,
        val duration: Double,
    ) : TrackPlayerEvent(EVENT_PLAYBACK_PROGRESS) {
        override fun toPayload(): Map<String, Any?> =
            mapOf(
                "position" to position,
                "bufferedPosition" to bufferedPosition,
                "duration" to duration,
            )
    }

    data class PlaybackStateChanged(
        val state: PlaybackStateValue,
        val error: String? = null,
    ) : TrackPlayerEvent(EVENT_PLAYBACK_STATE_CHANGED) {
        override fun toPayload(): Map<String, Any?> = buildMap {
            put("state", state.value)
            if (error != null) put("error", error)
        }
    }

    data class IsPlayingChanged(val isPlaying: Boolean) :
        TrackPlayerEvent(EVENT_IS_PLAYING_CHANGED) {
        override fun toPayload(): Map<String, Any?> = mapOf("isPlaying" to isPlaying)
    }

    data class PlaybackError(
        val code: PlaybackErrorCode,
        val message: String,
        val trackIndex: Int,
    ) : TrackPlayerEvent(EVENT_PLAYBACK_ERROR) {
        override fun toPayload(): Map<String, Any?> =
            mapOf(
                "code" to code.value,
                "message" to message,
                "trackIndex" to trackIndex,
            )
    }

    data class RepeatModeChanged(val repeatMode: LoopMode) :
        TrackPlayerEvent(EVENT_REPEAT_MODE_CHANGED) {
        override fun toPayload(): Map<String, Any?> = mapOf("repeatMode" to repeatMode.value)
    }

    data class ShuffleModeChanged(
        val isShuffleEnabled: Boolean,
        val playbackOrder: List<Int>,
    ) : TrackPlayerEvent(EVENT_SHUFFLE_MODE_CHANGED) {
        override fun toPayload(): Map<String, Any?> =
            mapOf(
                "isShuffleEnabled" to isShuffleEnabled,
                "playbackOrder" to playbackOrder,
            )
    }

    data class VolumeChanged(val volume: Double) : TrackPlayerEvent(EVENT_VOLUME_CHANGED) {
        override fun toPayload(): Map<String, Any?> = mapOf("volume" to volume)
    }

    data class PlaybackSpeedChanged(val speed: Double) :
        TrackPlayerEvent(EVENT_PLAYBACK_SPEED_CHANGED) {
        override fun toPayload(): Map<String, Any?> = mapOf("speed" to speed)
    }

    data class PlaybackEnded(val track: Int) : TrackPlayerEvent(EVENT_PLAYBACK_ENDED) {
        override fun toPayload(): Map<String, Any?> = mapOf("track" to track)
    }

    data class QueueChanged(
        val tracks: List<AudioSource>,
        val playbackOrder: List<Int>,
        val currentIndex: Int,
        val reason: QueueChangedReason,
    ) : TrackPlayerEvent(EVENT_QUEUE_CHANGED) {
        override fun toPayload(): Map<String, Any?> =
            mapOf(
                "tracks" to tracks.map { it.toEventMap() },
                "playbackOrder" to playbackOrder,
                "currentIndex" to currentIndex,
                "reason" to reason.value,
            )
    }

    data class TrackChanged(
        val track: Int,
        val reason: TrackChangedReason,
    ) : TrackPlayerEvent(EVENT_TRACK_CHANGED) {
        override fun toPayload(): Map<String, Any?> =
            mapOf("track" to track, "reason" to reason.value)
    }

    data class MetadataChanged(val metadata: Metadata) : TrackPlayerEvent(EVENT_METADATA_CHANGED) {
        override fun toPayload(): Map<String, Any?> = mapOf("metadata" to metadata.toEventMap())
    }

    data class IcyMetadataReceived(val record: IcyMetadataRecord) :
        TrackPlayerEvent(EVENT_ICY_METADATA_RECEIVED) {
        override fun toPayload(): Map<String, Any?> = record.toEventMap()
    }

    data class SleepTimerChanged(val timer: SleepTimerState?) :
        TrackPlayerEvent(EVENT_SLEEP_TIMER_CHANGED) {
        override fun toPayload(): Map<String, Any?> = mapOf("timer" to timer?.toEventMap())
    }

    data class SleepTimerComplete(val mode: SleepTimerMode) :
        TrackPlayerEvent(EVENT_SLEEP_TIMER_COMPLETE) {
        override fun toPayload(): Map<String, Any?> = mapOf("mode" to mode.value)
    }

    data class AutoplayTrackRequested(
        val requestId: String,
        val currentIndex: Int,
    ) : TrackPlayerEvent(EVENT_AUTOPLAY_TRACK_REQUESTED) {
        override fun toPayload(): Map<String, Any?> =
            mapOf("requestId" to requestId, "currentIndex" to currentIndex)
    }

    data class AutoplayTrackChanged(val track: AudioSource?) :
        TrackPlayerEvent(EVENT_AUTOPLAY_TRACK_CHANGED) {
        override fun toPayload(): Map<String, Any?> = mapOf("track" to track?.toEventMap())
    }

    data class TrackSourceRequested(
        val requestId: String,
        val index: Int,
        val reason: TrackSourceRequestReason,
        val errorCode: PlaybackErrorCode? = null,
        val errorMessage: String? = null,
    ) : TrackPlayerEvent(EVENT_TRACK_SOURCE_REQUESTED) {
        override fun toPayload(): Map<String, Any?> = buildMap {
            put("requestId", requestId)
            put("index", index)
            put("reason", reason.value)
            if (errorCode != null || errorMessage != null) {
                put(
                    "error",
                    mapOf(
                        "code" to (errorCode ?: PlaybackErrorCode.UNKNOWN).value,
                        "message" to (errorMessage ?: "Playback error"),
                        "trackIndex" to index,
                    ),
                )
            }
        }
    }

    data object RemotePlay : TrackPlayerEvent(EVENT_REMOTE_PLAY), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = emptyMap()
    }

    data object RemotePause : TrackPlayerEvent(EVENT_REMOTE_PAUSE), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = emptyMap()
    }

    data object RemoteNext : TrackPlayerEvent(EVENT_REMOTE_NEXT), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = emptyMap()
    }

    data object RemotePrevious : TrackPlayerEvent(EVENT_REMOTE_PREVIOUS), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = emptyMap()
    }

    data class RemoteSeek(val position: Double) :
        TrackPlayerEvent(EVENT_REMOTE_SEEK), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = mapOf("position" to position)
    }

    data class RemoteForward(val interval: Double) :
        TrackPlayerEvent(EVENT_REMOTE_FORWARD), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = mapOf("interval" to interval)
    }

    data class RemoteBackward(val interval: Double) :
        TrackPlayerEvent(EVENT_REMOTE_BACKWARD), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = mapOf("interval" to interval)
    }

    data object RemoteStop : TrackPlayerEvent(EVENT_REMOTE_STOP), RemotePlayerEvent {
        override val asTrackPlayerEvent: TrackPlayerEvent
            get() = this

        override fun toPayload(): Map<String, Any?> = emptyMap()
    }

    companion object {
        const val EVENT_PLAYBACK_PROGRESS = "playbackProgress"
        const val EVENT_PLAYBACK_STATE_CHANGED = "playbackStateChanged"
        const val EVENT_IS_PLAYING_CHANGED = "isPlayingChanged"
        const val EVENT_PLAYBACK_ERROR = "playbackError"
        const val EVENT_REPEAT_MODE_CHANGED = "repeatModeChanged"
        const val EVENT_SHUFFLE_MODE_CHANGED = "shuffleModeChanged"
        const val EVENT_VOLUME_CHANGED = "volumeChanged"
        const val EVENT_PLAYBACK_SPEED_CHANGED = "playbackSpeedChanged"
        const val EVENT_PLAYBACK_ENDED = "playbackEnded"
        const val EVENT_QUEUE_CHANGED = "queueChanged"
        const val EVENT_TRACK_CHANGED = "trackChanged"
        const val EVENT_METADATA_CHANGED = "metadataChanged"
        const val EVENT_ICY_METADATA_RECEIVED = "icyMetadataReceived"
        const val EVENT_SLEEP_TIMER_CHANGED = "sleepTimerChanged"
        const val EVENT_SLEEP_TIMER_COMPLETE = "sleepTimerComplete"
        const val EVENT_AUTOPLAY_TRACK_REQUESTED = "autoplayTrackRequested"
        const val EVENT_AUTOPLAY_TRACK_CHANGED = "autoplayTrackChanged"
        const val EVENT_TRACK_SOURCE_REQUESTED = "trackSourceRequested"
        const val EVENT_REMOTE_PLAY = "remotePlay"
        const val EVENT_REMOTE_PAUSE = "remotePause"
        const val EVENT_REMOTE_NEXT = "remoteNext"
        const val EVENT_REMOTE_PREVIOUS = "remotePrevious"
        const val EVENT_REMOTE_SEEK = "remoteSeek"
        const val EVENT_REMOTE_FORWARD = "remoteForward"
        const val EVENT_REMOTE_BACKWARD = "remoteBackward"
        const val EVENT_REMOTE_STOP = "remoteStop"

        val ALL_EVENT_NAMES: Array<String> =
            arrayOf(
                EVENT_PLAYBACK_PROGRESS,
                EVENT_PLAYBACK_STATE_CHANGED,
                EVENT_IS_PLAYING_CHANGED,
                EVENT_PLAYBACK_ERROR,
                EVENT_REPEAT_MODE_CHANGED,
                EVENT_SHUFFLE_MODE_CHANGED,
                EVENT_VOLUME_CHANGED,
                EVENT_PLAYBACK_SPEED_CHANGED,
                EVENT_PLAYBACK_ENDED,
                EVENT_QUEUE_CHANGED,
                EVENT_TRACK_CHANGED,
                EVENT_METADATA_CHANGED,
                EVENT_ICY_METADATA_RECEIVED,
                EVENT_SLEEP_TIMER_CHANGED,
                EVENT_SLEEP_TIMER_COMPLETE,
                EVENT_AUTOPLAY_TRACK_REQUESTED,
                EVENT_AUTOPLAY_TRACK_CHANGED,
                EVENT_TRACK_SOURCE_REQUESTED,
                EVENT_REMOTE_PLAY,
                EVENT_REMOTE_PAUSE,
                EVENT_REMOTE_NEXT,
                EVENT_REMOTE_PREVIOUS,
                EVENT_REMOTE_SEEK,
                EVENT_REMOTE_FORWARD,
                EVENT_REMOTE_BACKWARD,
                EVENT_REMOTE_STOP,
            )
    }
}
