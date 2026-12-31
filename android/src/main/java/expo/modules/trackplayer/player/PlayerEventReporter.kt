package expo.modules.trackplayer.player

import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Metadata as Media3Metadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.PlaybackErrorCode
import expo.modules.trackplayer.models.PlaybackStateValue
import expo.modules.trackplayer.models.TrackPlayerEvent

/** Focused Media3 listener and periodic progress reporter for [AudioPlaylist]. */
@UnstableApi
internal class PlayerEventReporter(
    private val player: ExoPlayer,
    private val updateIntervalMs: Long,
    private val emitEvent: (TrackPlayerEvent) -> Unit,
    private val getCurrentSource: () -> AudioSource?,
    private val onProgressTick: (positionMs: Long, durationMs: Long, isPlaying: Boolean) -> Unit,
    private val onMediaItemTransition: (mediaItem: MediaItem?, reason: Int) -> Unit,
    private val onPlaybackEnded: () -> Unit,
    private val onPlayingStarted: () -> Unit,
    private val onMetadata: (Media3Metadata) -> Unit,
    private val onShuffleChanged: (Boolean) -> Unit,
    private val isSourceRequestPending: () -> Boolean = { false },
    private val onPlayWhenReadyEndOfMediaItem: (() -> Unit)? = null,
    private val onPlayerErrorIntercept:
        ((error: PlaybackException, code: PlaybackErrorCode, message: String) -> Boolean)? =
        null,
) {
    var isPlayingSnapshot = false
        private set

    var lastReportedState: PlaybackStateValue = PlaybackStateValue.IDLE
    private var hasErrorState = false
    private var isUpdating = false

    private val handler = Handler(Looper.getMainLooper())
    private val updateRunnable =
        object : Runnable {
            override fun run() {
                if (!isUpdating) return
                if (!player.isPlaying) {
                    stopUpdating()
                    return
                }
                sendProgressUpdate()
                onProgressTick(player.currentPosition, player.duration, true)
                handler.postDelayed(this, updateIntervalMs.coerceAtLeast(100L))
            }
        }

    private val listener =
        object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                val isTransient =
                    !isPlaying &&
                        player.playWhenReady &&
                        player.playbackState == Player.STATE_BUFFERING
                if (!isTransient) {
                    emitIsPlayingIfChanged(isPlaying)
                }
                if (isPlaying) {
                    hasErrorState = false
                    startUpdating()
                    onPlayingStarted()
                } else {
                    stopUpdating()
                }
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (
                    playbackState == Player.STATE_READY || playbackState == Player.STATE_BUFFERING
                ) {
                    hasErrorState = false
                }
                if (playbackState == Player.STATE_ENDED) {
                    stopUpdating()
                    emitIsPlayingIfChanged(false)
                    onPlaybackEnded()
                }
                sendPlaybackStateUpdate()
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                if (
                    !playWhenReady &&
                        reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM
                ) {
                    onPlayWhenReadyEndOfMediaItem?.invoke()
                }
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                this@PlayerEventReporter.onMediaItemTransition(mediaItem, reason)
            }

            override fun onPositionDiscontinuity(
                oldPosition: Player.PositionInfo,
                newPosition: Player.PositionInfo,
                reason: Int,
            ) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                    sendProgressUpdate()
                    onProgressTick(newPosition.positionMs, player.duration, player.isPlaying)
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                stopUpdating()
                emitIsPlayingIfChanged(false)
                emitClassifiedError(error)
            }

            override fun onVolumeChanged(volume: Float) {
                emitEvent(TrackPlayerEvent.VolumeChanged(volume.toDouble()))
            }

            override fun onPlaybackParametersChanged(playbackParameters: PlaybackParameters) {
                emitEvent(
                    TrackPlayerEvent.PlaybackSpeedChanged(playbackParameters.speed.toDouble())
                )
            }

            override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) {
                onShuffleChanged(shuffleModeEnabled)
            }

            override fun onMetadata(metadata: Media3Metadata) {
                this@PlayerEventReporter.onMetadata(metadata)
            }
        }

    fun install() {
        player.addListener(listener)
    }

    fun release() {
        stopUpdating()
        player.removeListener(listener)
    }

    fun sendProgressUpdate() {
        val source = getCurrentSource()
        val duration =
            if (source?.isLive == true) {
                0.0
            } else if (player.duration != C.TIME_UNSET && player.duration > 0L) {
                player.duration / 1000.0
            } else {
                source?.duration?.takeIf { it.isFinite() && it > 0.0 } ?: 0.0
            }
        val buffered =
            if (player.bufferedPosition != C.TIME_UNSET) {
                (player.bufferedPosition / 1000.0).coerceAtLeast(0.0)
            } else {
                0.0
            }
        emitEvent(
            TrackPlayerEvent.PlaybackProgress(
                position = (player.currentPosition / 1000.0).coerceAtLeast(0.0),
                bufferedPosition = buffered,
                duration = duration,
            )
        )
    }

    fun emitIsPlayingIfChanged(isPlaying: Boolean) {
        if (isPlaying == isPlayingSnapshot) return
        isPlayingSnapshot = isPlaying
        emitEvent(TrackPlayerEvent.IsPlayingChanged(isPlaying))
    }

    fun clearErrorState() {
        hasErrorState = false
    }

    fun sendPlaybackStateUpdate() {
        val state =
            when {
                isSourceRequestPending() -> PlaybackStateValue.BUFFERING
                player.playbackState == Player.STATE_IDLE ->
                    if (hasErrorState || player.playerError != null) PlaybackStateValue.ERROR
                    else PlaybackStateValue.IDLE
                player.playbackState == Player.STATE_BUFFERING -> PlaybackStateValue.BUFFERING
                player.playbackState == Player.STATE_READY -> PlaybackStateValue.READY
                player.playbackState == Player.STATE_ENDED -> PlaybackStateValue.ENDED
                else -> PlaybackStateValue.IDLE
            }
        if (state == lastReportedState) return
        lastReportedState = state
        emitEvent(TrackPlayerEvent.PlaybackStateChanged(state = state))
    }

    private fun startUpdating() {
        if (isUpdating) return
        isUpdating = true
        handler.removeCallbacks(updateRunnable)
        handler.post(updateRunnable)
    }

    private fun stopUpdating() {
        if (!isUpdating) return
        isUpdating = false
        handler.removeCallbacks(updateRunnable)
    }

    private fun emitClassifiedError(error: PlaybackException) {
        val code =
            when (error.errorCode) {
                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
                PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
                PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND,
                PlaybackException.ERROR_CODE_IO_NO_PERMISSION,
                PlaybackException.ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED,
                PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE,
                PlaybackException.ERROR_CODE_IO_UNSPECIFIED -> PlaybackErrorCode.NETWORK

                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
                PlaybackException.ERROR_CODE_TIMEOUT -> PlaybackErrorCode.TIMEOUT

                PlaybackException.ERROR_CODE_DECODER_INIT_FAILED,
                PlaybackException.ERROR_CODE_DECODING_FAILED,
                PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES,
                PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
                PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
                PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
                PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED,
                PlaybackException.ERROR_CODE_PARSING_MANIFEST_UNSUPPORTED ->
                    PlaybackErrorCode.DECODING

                else -> PlaybackErrorCode.UNKNOWN
            }
        val message = error.message ?: "Playback error"
        if (onPlayerErrorIntercept?.invoke(error, code, message) == true) {
            return
        }
        hasErrorState = true
        android.util.Log.e(
            "ExpoTrackPlayer",
            "Playback error (${error.errorCodeName}): ${error.message}",
            error,
        )
        emitError(code, message, player.currentMediaItemIndex)
    }

    fun emitError(code: PlaybackErrorCode, message: String, trackIndex: Int) {
        hasErrorState = true
        emitEvent(TrackPlayerEvent.PlaybackError(code, message, trackIndex))
        sendPlaybackStateUpdate()
    }
}
