package expo.modules.trackplayer.managers

import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.preload.DefaultPreloadManager
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.LoopMode
import expo.modules.trackplayer.models.TrackPlayerEvent
import java.util.UUID

/**
 * Manages `RepeatMode.Autoplay` recommendation requests, internal Media3 preloading via
 * [DefaultPreloadManager], and staged gapless promotion at the end of the queue.
 */
@UnstableApi
internal class AutoplayManager(
    private val preloadManager: DefaultPreloadManager,
    private val createMediaItem: (AudioSource) -> MediaItem?,
    private val emitEvent: (TrackPlayerEvent) -> Unit,
    private val onPromoteToQueue:
        (source: AudioSource, mediaItem: MediaItem, alreadyStaged: Boolean) -> Unit,
    private val onEmitBufferingForWait: () -> Unit,
    private val onWaitEndedWithoutTrack: () -> Unit,
) {
    enum class State {
        INACTIVE,
        REQUESTED,
        PRELOADING,
        STAGED,
        WAITING_FOR_NEXT,
        EXHAUSTED,
    }

    var state: State = State.INACTIVE
        private set

    private var activeRequestId: String? = null
    private var lastRequestedKey: Triple<Int, String, Long>? = null
    private var queueVersion: Long = 0L

    var pendingSource: AudioSource? = null
        private set

    var pendingMediaItem: MediaItem? = null
        private set

    private var preloadedMediaSource: MediaSource? = null

    /**
     * Index of the hidden staged autoplay item inside ExoPlayer while [state] == [State.STAGED].
     * This index is never exposed in logical queue snapshots or `queueChanged`.
     */
    var stagedPlayerIndex: Int = C.INDEX_UNSET
        private set

    private val handler = Handler(Looper.getMainLooper())
    private var waitTimeoutRunnable: Runnable? = null
    private var hasEmittedTrack = false

    fun bumpQueueVersion() {
        queueVersion++
    }

    fun isStagedItem(playerIndex: Int): Boolean =
        state == State.STAGED &&
            stagedPlayerIndex != C.INDEX_UNSET &&
            playerIndex == stagedPlayerIndex

    fun isStagedMediaItem(mediaItem: MediaItem?): Boolean {
        val pending = pendingMediaItem ?: return false
        return state == State.STAGED &&
            mediaItem != null &&
            mediaItem.mediaId == pending.mediaId &&
            mediaItem.localConfiguration?.tag === pending.localConfiguration?.tag
    }

    fun onTrackOrOrderChanged(
        player: ExoPlayer,
        currentIndex: Int,
        currentTrack: AudioSource?,
        isLastInPlaybackOrder: Boolean,
        loopMode: LoopMode,
    ) {
        if (
            loopMode != LoopMode.AUTOPLAY ||
                currentIndex < 0 ||
                currentTrack == null ||
                !isLastInPlaybackOrder
        ) {
            if (state != State.INACTIVE) {
                cancel(player)
            }
            return
        }

        val trackKey = Triple(currentIndex, currentTrack.id ?: currentTrack.uri ?: "", queueVersion)
        if (trackKey == lastRequestedKey && state != State.INACTIVE) {
            return
        }

        // Entering the last track in playback order while in Autoplay mode
        cancel(player)
        lastRequestedKey = trackKey
        val reqId = UUID.randomUUID().toString()
        activeRequestId = reqId
        state = State.REQUESTED

        emitEvent(
            TrackPlayerEvent.AutoplayTrackRequested(
                requestId = reqId,
                currentIndex = currentIndex,
            )
        )
    }

    fun setAutoplayTrack(requestId: String, source: AudioSource?, player: ExoPlayer) {
        if (requestId != activeRequestId) {
            return
        }
        val wasWaiting = state == State.WAITING_FOR_NEXT
        clearWaitTimeout()

        if (source == null) {
            clearPreload()
            activeRequestId = null
            state = if (wasWaiting) State.INACTIVE else State.EXHAUSTED
            emitTrackChanged(null)
            if (wasWaiting) {
                onWaitEndedWithoutTrack()
            }
            return
        }

        val mediaItem = createMediaItem(source)
        if (mediaItem == null) {
            clearPreload()
            activeRequestId = null
            state = State.EXHAUSTED
            emitTrackChanged(null)
            if (wasWaiting) {
                onWaitEndedWithoutTrack()
            }
            return
        }

        pendingSource = source
        pendingMediaItem = mediaItem

        if (wasWaiting) {
            // User already hit next() while recommendation was in flight; play immediately.
            promoteImmediately(player)
            return
        }

        // Start internal preloading via Media3 DefaultPreloadManager (NOT added to ExoPlayer yet).
        state = State.PRELOADING
        emitTrackChanged(source)
        try {
            preloadManager.add(mediaItem, 0)
            preloadManager.setCurrentPlayingIndex(0)
            preloadManager.invalidate()
            preloadedMediaSource = preloadManager.getMediaSource(mediaItem)
        } catch (_: Exception) {
            preloadedMediaSource = null
        }

        // If playback already ended while awaiting the response, play now.
        if (player.playbackState == ExoPlayer.STATE_ENDED) {
            promoteImmediately(player)
        }
    }

    fun onProgress(positionMs: Long, durationMs: Long, isPlaying: Boolean, player: ExoPlayer) {
        if (durationMs <= 0L || durationMs == C.TIME_UNSET) {
            return
        }
        val remainingMs = durationMs - positionMs

        when (state) {
            State.PRELOADING -> {
                if (isPlaying && remainingMs in 0..COMMIT_WINDOW_MS) {
                    stageInPlayer(player)
                }
            }

            State.STAGED -> {
                // User sought back outside the commit window -> roll back staged tail item, keep
                // preload warm.
                if (remainingMs > ROLLBACK_WINDOW_MS) {
                    rollbackStagedItem(player)
                    state = State.PRELOADING
                }
            }

            else -> Unit
        }
    }

    /**
     * Handles manual `next()` when on the last track in `RepeatMode.Autoplay`. Returns `true` if
     * Autoplay handled the action.
     */
    fun onManualNext(player: ExoPlayer): Boolean {
        return when (state) {
            State.STAGED -> {
                val targetIndex = stagedPlayerIndex
                if (targetIndex != C.INDEX_UNSET && targetIndex < player.mediaItemCount) {
                    player.seekToDefaultPosition(targetIndex)
                    player.play()
                    true
                } else {
                    false
                }
            }

            State.PRELOADING -> {
                promoteImmediately(player)
                true
            }

            State.REQUESTED -> {
                state = State.WAITING_FOR_NEXT
                onEmitBufferingForWait()
                scheduleWaitTimeout()
                true
            }

            State.WAITING_FOR_NEXT -> true

            else -> false
        }
    }

    /**
     * Called when ExoPlayer transitions onto the hidden staged autoplay item (gaplessly or via
     * `next()`).
     */
    fun onStagedItemTransitioned() {
        val source = pendingSource ?: return
        val mediaItem = pendingMediaItem ?: return
        clearWaitTimeout()
        clearPreloadReferencesOnly()
        stagedPlayerIndex = C.INDEX_UNSET
        activeRequestId = null
        lastRequestedKey = null
        state = State.INACTIVE
        emitTrackChanged(null)
        onPromoteToQueue(source, mediaItem, true)
    }

    /**
     * Fallback when playback reaches `STATE_ENDED` before the commit window ran (e.g. unknown or
     * short duration). Returns `true` if Autoplay consumed the end event.
     */
    fun onQueueEndedFallback(player: ExoPlayer): Boolean {
        return when (state) {
            State.PRELOADING -> {
                promoteImmediately(player)
                true
            }

            State.STAGED -> {
                val idx = stagedPlayerIndex
                if (idx != C.INDEX_UNSET && idx < player.mediaItemCount) {
                    player.seekToDefaultPosition(idx)
                    player.play()
                    true
                } else {
                    false
                }
            }

            else -> false
        }
    }

    fun cancel(player: ExoPlayer) {
        clearWaitTimeout()
        if (state == State.STAGED) {
            rollbackStagedItem(player)
        }
        clearPreload()
        activeRequestId = null
        lastRequestedKey = null
        state = State.INACTIVE
        emitTrackChanged(null)
    }

    fun release() {
        clearWaitTimeout()
        clearPreload()
        try {
            preloadManager.release()
        } catch (_: Exception) {}
    }

    private fun stageInPlayer(player: ExoPlayer) {
        val item = pendingMediaItem ?: return
        if (stagedPlayerIndex != C.INDEX_UNSET) {
            return
        }
        val insertIndex = player.mediaItemCount
        val prepared = preloadedMediaSource
        if (prepared != null) {
            player.addMediaSource(insertIndex, prepared)
        } else {
            player.addMediaItem(insertIndex, item)
        }
        stagedPlayerIndex = insertIndex
        state = State.STAGED
    }

    private fun rollbackStagedItem(player: ExoPlayer) {
        val idx = stagedPlayerIndex
        stagedPlayerIndex = C.INDEX_UNSET
        if (
            idx != C.INDEX_UNSET &&
                idx < player.mediaItemCount &&
                player.currentMediaItemIndex != idx
        ) {
            player.removeMediaItem(idx)
        }
    }

    private fun promoteImmediately(player: ExoPlayer) {
        val source = pendingSource ?: return
        val mediaItem = pendingMediaItem ?: return
        val prepared = preloadedMediaSource
        clearWaitTimeout()
        clearPreloadReferencesOnly()
        stagedPlayerIndex = C.INDEX_UNSET
        activeRequestId = null
        lastRequestedKey = null
        state = State.INACTIVE
        emitTrackChanged(null)

        val insertIndex = player.mediaItemCount
        if (prepared != null) {
            player.addMediaSource(insertIndex, prepared)
        } else {
            player.addMediaItem(insertIndex, mediaItem)
        }
        onPromoteToQueue(source, mediaItem, false)
        player.seekToDefaultPosition(insertIndex)
        player.prepare()
        player.play()
    }

    private fun clearPreload() {
        pendingMediaItem?.let { item ->
            try {
                preloadManager.remove(item)
            } catch (_: Exception) {}
        }
        clearPreloadReferencesOnly()
    }

    private fun clearPreloadReferencesOnly() {
        pendingSource = null
        pendingMediaItem = null
        preloadedMediaSource = null
    }

    private fun scheduleWaitTimeout() {
        clearWaitTimeout()
        val runnable = Runnable {
            if (state == State.WAITING_FOR_NEXT) {
                activeRequestId = null
                state = State.INACTIVE
                onWaitEndedWithoutTrack()
            }
        }
        waitTimeoutRunnable = runnable
        handler.postDelayed(runnable, NEXT_WAIT_TIMEOUT_MS)
    }

    private fun clearWaitTimeout() {
        waitTimeoutRunnable?.let { handler.removeCallbacks(it) }
        waitTimeoutRunnable = null
    }

    private fun emitTrackChanged(source: AudioSource?) {
        if (source == null && !hasEmittedTrack) return
        hasEmittedTrack = source != null
        emitEvent(TrackPlayerEvent.AutoplayTrackChanged(source))
    }

    companion object {
        private const val COMMIT_WINDOW_MS = 2_000L
        private const val ROLLBACK_WINDOW_MS = 3_000L
        internal const val PRELOAD_DURATION_MS = 10_000L
        private const val NEXT_WAIT_TIMEOUT_MS = 10_000L
    }
}
