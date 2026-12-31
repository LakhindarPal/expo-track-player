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
    private val onStartPromotedTrack: ((insertIndex: Int, player: ExoPlayer) -> Unit)? = null,
    private val schedule: (delayMs: Long, action: () -> Unit) -> () -> Unit = defaultScheduler(),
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
    private var promotedMediaItem: MediaItem? = null

    /**
     * Index of the hidden staged autoplay item inside ExoPlayer while [state] == [State.STAGED].
     * This index is never exposed in logical queue snapshots or `queueChanged`.
     */
    var stagedPlayerIndex: Int = C.INDEX_UNSET
        private set

    private var cancelWaitTimeout: (() -> Unit)? = null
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
            promoteImmediately(player)
            return
        }

        // Preload without adding to ExoPlayer yet.
        activeRequestId = null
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

        if (player.playbackState == ExoPlayer.STATE_ENDED && player.playWhenReady) {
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
    fun onManualNext(player: ExoPlayer): Boolean = handleAdvance(player, pauseWhileWaiting = true)

    /**
     * Called when ExoPlayer transitions onto the hidden staged autoplay item (gaplessly or via
     * `next()`).
     */
    fun onStagedItemTransitioned(player: ExoPlayer) {
        val source = pendingSource ?: return
        val mediaItem = pendingMediaItem ?: return
        clearWaitTimeout()
        releasePreviouslyPromotedExcept(mediaItem, player)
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
    fun onQueueEndedFallback(player: ExoPlayer): Boolean =
        handleAdvance(player, pauseWhileWaiting = false)

    private fun handleAdvance(player: ExoPlayer, pauseWhileWaiting: Boolean): Boolean =
        when (state) {
            State.STAGED -> {
                val targetIndex = stagedPlayerIndex
                if (targetIndex != C.INDEX_UNSET && targetIndex < player.mediaItemCount) {
                    player.seekToDefaultPosition(targetIndex)
                    if (player.playWhenReady) {
                        player.play()
                    }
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
                if (pauseWhileWaiting) {
                    player.pause()
                }
                state = State.WAITING_FOR_NEXT
                onEmitBufferingForWait()
                scheduleWaitTimeout()
                true
            }

            State.WAITING_FOR_NEXT -> true

            else -> false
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

    private fun appendItemToPlayer(
        player: ExoPlayer,
        insertIndex: Int,
        item: MediaItem,
        prepared: MediaSource?,
    ) {
        if (prepared != null) {
            player.addMediaSource(insertIndex, prepared)
        } else {
            player.addMediaItem(insertIndex, item)
        }
    }

    private fun stageInPlayer(player: ExoPlayer) {
        val item = pendingMediaItem ?: return
        if (stagedPlayerIndex != C.INDEX_UNSET) {
            return
        }
        val insertIndex = player.mediaItemCount
        appendItemToPlayer(player, insertIndex, item, preloadedMediaSource)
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
            // MediaSource may already have been attached/released when removed; clear ref so a
            // later re-stage creates a fresh source from pendingMediaItem.
            preloadedMediaSource = null
        }
    }

    private fun promoteImmediately(player: ExoPlayer) {
        val source = pendingSource ?: return
        val mediaItem = pendingMediaItem ?: return
        val prepared = preloadedMediaSource
        clearWaitTimeout()
        releasePreviouslyPromotedExcept(mediaItem, player)
        clearPreloadReferencesOnly()
        stagedPlayerIndex = C.INDEX_UNSET
        activeRequestId = null
        lastRequestedKey = null
        state = State.INACTIVE
        emitTrackChanged(null)

        val insertIndex = player.mediaItemCount
        appendItemToPlayer(player, insertIndex, mediaItem, prepared)
        onPromoteToQueue(source, mediaItem, false)
        if (onStartPromotedTrack != null) {
            onStartPromotedTrack.invoke(insertIndex, player)
        } else {
            player.seekToDefaultPosition(insertIndex)
            player.prepare()
            player.play()
        }
    }

    private fun releasePreviouslyPromotedExcept(current: MediaItem, player: ExoPlayer) {
        promotedMediaItem?.let { previous ->
            if (previous != current) {
                val stillInQueue =
                    (0 until player.mediaItemCount).any {
                        player.getMediaItemAt(it).mediaId == previous.mediaId
                    }
                if (!stillInQueue) {
                    try {
                        preloadManager.remove(previous)
                    } catch (_: Exception) {}
                }
            }
        }
        promotedMediaItem = current
    }

    private fun clearPreload() {
        pendingMediaItem?.let { item ->
            try {
                preloadManager.remove(item)
            } catch (_: Exception) {}
        }
        promotedMediaItem?.let { item ->
            try {
                preloadManager.remove(item)
            } catch (_: Exception) {}
        }
        promotedMediaItem = null
        clearPreloadReferencesOnly()
    }

    private fun clearPreloadReferencesOnly() {
        pendingSource = null
        pendingMediaItem = null
        preloadedMediaSource = null
    }

    private fun scheduleWaitTimeout() {
        clearWaitTimeout()
        cancelWaitTimeout =
            schedule(NEXT_WAIT_TIMEOUT_MS) {
                cancelWaitTimeout = null
                if (state == State.WAITING_FOR_NEXT) {
                    activeRequestId = null
                    state = State.INACTIVE
                    onWaitEndedWithoutTrack()
                }
            }
    }

    private fun clearWaitTimeout() {
        cancelWaitTimeout?.invoke()
        cancelWaitTimeout = null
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
        internal const val NEXT_WAIT_TIMEOUT_MS = 10_000L
        private val mainHandler by lazy { Handler(Looper.getMainLooper()) }

        private fun defaultScheduler(): (Long, () -> Unit) -> () -> Unit = { delayMs, action ->
            val runnable = Runnable(action)
            mainHandler.postDelayed(runnable, delayMs)
            val cancel: () -> Unit = { mainHandler.removeCallbacks(runnable) }
            cancel
        }
    }
}
