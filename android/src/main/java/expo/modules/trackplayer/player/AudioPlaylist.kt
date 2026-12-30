package expo.modules.trackplayer.player

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ShuffleOrder
import androidx.media3.exoplayer.source.preload.DefaultPreloadManager
import androidx.media3.exoplayer.source.preload.TargetPreloadStatusControl
import androidx.media3.session.MediaSession
import expo.modules.kotlin.AppContext
import expo.modules.trackplayer.managers.AutoplayManager
import expo.modules.trackplayer.managers.IcyMetadataManager
import expo.modules.trackplayer.managers.SleepTimerManager
import expo.modules.trackplayer.managers.TrackSourceManager
import expo.modules.trackplayer.models.AudioContentType
import expo.modules.trackplayer.models.AudioMixingMode
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.LoopMode
import expo.modules.trackplayer.models.Metadata
import expo.modules.trackplayer.models.PlaybackErrorCode
import expo.modules.trackplayer.models.PlaybackStateValue
import expo.modules.trackplayer.models.QueueChangedReason
import expo.modules.trackplayer.models.RemoteControlConfig
import expo.modules.trackplayer.models.RemotePlayerEvent
import expo.modules.trackplayer.models.SetQueueOptions
import expo.modules.trackplayer.models.SetupOptions
import expo.modules.trackplayer.models.TrackChangedReason
import expo.modules.trackplayer.models.TrackPlayerEvent
import expo.modules.trackplayer.models.TrackSourcePatch
import expo.modules.trackplayer.models.TrackSourceRequestReason
import expo.modules.trackplayer.service.AudioPlaybackServiceConnection
import expo.modules.trackplayer.utils.StreamMetadataExtractor
import expo.modules.trackplayer.utils.TrackMediaSourceFactory
import expo.modules.trackplayer.utils.buildBasicMediaSession
import java.lang.ref.WeakReference
import java.util.Random

private enum class PlayerMutation {
    NONE,
    NEXT,
    PREVIOUS,
    SKIP_TO,
}

@UnstableApi
internal class AudioPlaylist(
    context: Context,
    override val appContext: AppContext,
    dataSourceFactory: DataSource.Factory,
    updateInterval: Double = 500.0,
    options: SetupOptions? = null,
    private val emitEvent: (TrackPlayerEvent) -> Unit,
) : LockScreenPlayable {

    private val mediaSourceFactory = TrackMediaSourceFactory(context, dataSourceFactory)

    // Share one DefaultPreloadManager.Builder between PreloadManager and ExoPlayer (required by
    // Media3).
    private val preloadManagerBuilder =
        DefaultPreloadManager.Builder(
            context,
            TargetPreloadStatusControl<Int, DefaultPreloadManager.PreloadStatus> { _ ->
                DefaultPreloadManager.PreloadStatus.specifiedRangeLoaded(
                    AutoplayManager.PRELOAD_DURATION_MS
                )
            },
        )

    private val preloadManager: DefaultPreloadManager = preloadManagerBuilder.build()

    override val player: ExoPlayer =
        preloadManagerBuilder
            .buildExoPlayer(
                ExoPlayer.Builder(context)
                    .setLooper(context.mainLooper)
                    .setMediaSourceFactory(mediaSourceFactory)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(C.USAGE_MEDIA)
                            .setContentType(
                                if (options?.contentType == AudioContentType.SPEECH)
                                    C.AUDIO_CONTENT_TYPE_SPEECH
                                else C.AUDIO_CONTENT_TYPE_MUSIC
                            )
                            .build(),
                        options?.audioMixing != AudioMixingMode.MIX,
                    )
                    .setHandleAudioBecomingNoisy(options?.pauseOnDisconnect ?: true)
            )
            .apply {
                preloadConfiguration = DEFAULT_PRELOAD_CONFIG
            }

    private val logicalSources = mutableListOf<AudioSource>()
    private var createMediaItemForSource: ((AudioSource) -> MediaItem?)? = null

    private var currentLoopMode = LoopMode.NONE
    private var previousMediaItemIndex = -1
    private var previousMediaItemId: String? = null
    private var playbackSessionActive = false
    private var suppressPlaybackEnded = false
    private var suppressTrackTransition = false
    private var mutationContext = PlayerMutation.NONE
    private var pendingAutoplayTransitionIndex = C.INDEX_UNSET

    private val mainHandler = Handler(Looper.getMainLooper())
    private val sleepTimerManager: SleepTimerManager =
        SleepTimerManager(
            onPause = { player.pause() },
            onPauseAtEndChanged = { shouldPause -> player.pauseAtEndOfMediaItems = shouldPause },
            onStateChanged = { timer -> emitEvent(TrackPlayerEvent.SleepTimerChanged(timer)) },
            onTriggered = { mode -> emitEvent(TrackPlayerEvent.SleepTimerComplete(mode)) },
        )

    override var isActiveForLockScreen = false
    override var metadata: Metadata? = null
    override var remoteControlConfig: RemoteControlConfig? = null
    override var mediaSession: MediaSession = buildBasicMediaSession(context, player) { play() }
    override val serviceConnection = AudioPlaybackServiceConnection(WeakReference(this), appContext)

    override val supportsNextTrack: Boolean
        get() =
            player.hasNextMediaItem() ||
                (currentLoopMode == LoopMode.AUTOPLAY && logicalSources.isNotEmpty())

    override val supportsPreviousTrack: Boolean
        get() = player.hasPreviousMediaItem() || logicalSources.isNotEmpty()

    val currentTrackIndex: Int
        get() = player.currentMediaItemIndex.takeIf { it in logicalSources.indices } ?: -1

    private val reporter: PlayerEventReporter =
        PlayerEventReporter(
            player = player,
            updateIntervalMs = updateInterval.toLong(),
            emitEvent = emitEvent,
            onProgressTick = { posMs, durMs, isPlaying ->
                if (currentLoopMode == LoopMode.AUTOPLAY && !sleepTimerManager.shouldPauseAtEnd) {
                    autoplayManager.onProgress(posMs, durMs, isPlaying, player)
                }
            },
            onMediaItemTransition = ::handleMediaItemTransition,
            onPlaybackEnded = ::handlePlaybackEnded,
            onPlayingStarted = {
                playbackSessionActive = true
                evaluateAutoplay()
            },
            onMetadata = { meta ->
                StreamMetadataExtractor.extract(meta)?.let {
                    icyMetadataManager.onMetadataReceived(it, metadata)
                }
            },
            onShuffleChanged = { enabled ->
                emitEvent(
                    TrackPlayerEvent.ShuffleModeChanged(
                        isShuffleEnabled = enabled,
                        playbackOrder = getPlaybackOrderSnapshot(),
                    )
                )
            },
            isSourceRequestPending = { trackSourceManager.pending != null },
            onPlayWhenReadyEndOfMediaItem = {
                sleepTimerManager.onTrackCompleted(hasNextOrRepeat = true)
            },
            onPlayerErrorIntercept = { error, code, message ->
                val idx = currentTrackIndex
                if (trackSourceManager.pending?.index == idx) {
                    true
                } else if (
                    TrackSourceManager.isAuthOrGoneHttpError(error) &&
                        trackSourceManager.canRetryError(idx)
                ) {
                    trackSourceManager.request(
                        index = idx,
                        reason = TrackSourceRequestReason.ERROR,
                        resumePositionMs = player.currentPosition.coerceAtLeast(0L),
                        wasPlaying = player.playWhenReady,
                        errorCode = code,
                        errorMessage = message,
                    )
                    true
                } else {
                    false
                }
            },
        )

    private val trackSourceManager: TrackSourceManager =
        TrackSourceManager(
            onRequest = { req ->
                emitEvent(
                    TrackPlayerEvent.TrackSourceRequested(
                        requestId = req.requestId,
                        index = req.index,
                        reason = req.reason,
                        errorCode = req.errorCode,
                        errorMessage = req.errorMessage,
                    )
                )
            },
            onWaiting = {
                reporter.lastReportedState = PlaybackStateValue.BUFFERING
                emitEvent(TrackPlayerEvent.PlaybackStateChanged(PlaybackStateValue.BUFFERING))
            },
            onResolved = { req, patch ->
                val existing = logicalSources.getOrNull(req.index) ?: return@TrackSourceManager
                val merged =
                    AudioSource(
                        id = existing.id,
                        uri = patch.uri ?: existing.uri,
                        headers = patch.headers ?: existing.headers,
                        title = existing.title,
                        artist = existing.artist,
                        album = existing.album,
                        artwork = existing.artwork,
                        duration = existing.duration,
                        isLive = existing.isLive,
                        mimeType = patch.mimeType ?: existing.mimeType,
                        expiresAt =
                            if (patch.uri != null && patch.expiresAt == null) null
                            else patch.expiresAt ?: existing.expiresAt,
                        extras = existing.extras,
                    )
                val newItem = createMediaItemForSource?.invoke(merged) ?: return@TrackSourceManager
                withQueueMutation(suppressTransition = true) {
                    logicalSources[req.index] = merged
                    player.replaceMediaItems(req.index, req.index + 1, listOf(newItem))
                    emitQueueChanged(
                        QueueChangedReason.REPLACE,
                        currentIndexOverride = currentTrackIndex,
                    )
                    if (req.index == currentTrackIndex) {
                        if (req.resumePositionMs > 0L) {
                            player.seekTo(req.index, req.resumePositionMs)
                        } else {
                            player.seekToDefaultPosition(req.index)
                        }
                        player.prepare()
                        if (req.wasPlaying) {
                            player.play()
                        }
                    }
                }
            },
            onFailed = { req ->
                val code = req.errorCode ?: PlaybackErrorCode.NETWORK
                val message =
                    req.errorMessage
                        ?: if (req.reason == TrackSourceRequestReason.MISSING) {
                            "Track source URI is missing"
                        } else {
                            "Track source URL expired and refresh failed"
                        }
                reporter.emitError(code, message, req.index)
            },
        )

    private val autoplayManager: AutoplayManager =
        AutoplayManager(
            preloadManager = preloadManager,
            createMediaItem = { createMediaItemForSource?.invoke(it) },
            emitEvent = emitEvent,
            onPromoteToQueue = { source, _, alreadyStaged ->
                logicalSources.add(source)
                autoplayManager.bumpQueueVersion()
                emitQueueChanged(QueueChangedReason.AUTOPLAY)
                if (alreadyStaged) {
                    val newIndex = logicalSources.lastIndex
                    previousMediaItemIndex = newIndex
                    previousMediaItemId = source.id ?: source.uri
                    emitTrackChanged(newIndex, TrackChangedReason.AUTOPLAY)
                    evaluateAutoplay()
                } else {
                    pendingAutoplayTransitionIndex = logicalSources.lastIndex
                }
            },
            onEmitBufferingForWait = {
                emitEvent(TrackPlayerEvent.PlaybackStateChanged(PlaybackStateValue.BUFFERING))
            },
            onWaitEndedWithoutTrack = {
                playbackSessionActive = false
                reporter.emitIsPlayingIfChanged(false)
                emitEvent(TrackPlayerEvent.PlaybackEnded(currentTrackIndex))
                emitEvent(TrackPlayerEvent.PlaybackStateChanged(PlaybackStateValue.ENDED))
            },
        )

    private val icyMetadataManager =
        IcyMetadataManager().apply {
            updateMetadataFromIcy = options?.updateMetadataFromIcy ?: false
            setListener { record, merged ->
                emitEvent(TrackPlayerEvent.IcyMetadataReceived(record))
                if (merged != null) {
                    metadata = merged
                    if (isActiveForLockScreen) {
                        serviceConnection.playbackServiceBinder
                            ?.service
                            ?.setPlayableMetadata(this@AudioPlaylist, merged)
                    }
                    emitMetadataChanged(merged)
                }
            }
        }

    init {
        reporter.install()
    }

    fun setMediaItemCreator(creator: (AudioSource) -> MediaItem?) {
        createMediaItemForSource = creator
    }

    override fun emitRemoteEvent(event: RemotePlayerEvent) {
        emitEvent(event.asTrackPlayerEvent)
    }

    fun play() {
        if (logicalSources.isNotEmpty()) {
            val idx = currentTrackIndex.takeIf { it >= 0 } ?: 0
            if (
                requestProactiveRefreshIfNeeded(
                    index = idx,
                    resumePositionMs = player.currentPosition.coerceAtLeast(0L),
                    wasPlaying = true,
                )
            ) {
                return
            }
            when {
                player.playbackState == Player.STATE_ENDED -> {
                    player.seekToDefaultPosition(idx)
                    player.prepare()
                }
                player.playbackState == Player.STATE_IDLE -> {
                    player.prepare()
                }
                player.currentMediaItemIndex == C.INDEX_UNSET -> {
                    player.seekToDefaultPosition(0)
                }
            }
        }
        player.play()
    }

    fun pause() = player.pause()

    fun seekTo(seconds: Double) = player.seekTo((seconds * 1000L).toLong())

    override fun stop() {
        clear()
        player.stop()
        reporter.lastReportedState = PlaybackStateValue.IDLE
        reporter.emitIsPlayingIfChanged(false)
        emitEvent(TrackPlayerEvent.PlaybackStateChanged(PlaybackStateValue.IDLE))
    }

    fun next() {
        if (
            currentLoopMode == LoopMode.AUTOPLAY &&
                isLastInPlaybackOrder() &&
                autoplayManager.onManualNext(player)
        ) {
            return
        }
        mutationContext = PlayerMutation.NEXT
        player.seekToNextMediaItem()
    }

    fun previous() {
        if (player.currentPosition <= player.maxSeekToPreviousPosition) {
            autoplayManager.cancel(player)
        }
        mutationContext = PlayerMutation.PREVIOUS
        player.seekToPreviousMediaItem()
    }

    override fun nextTrack() = next()

    override fun previousTrack() = previous()

    fun skipTo(index: Int) {
        if (index !in logicalSources.indices) return
        autoplayManager.cancel(player)
        trackSourceManager.cancel()
        trackSourceManager.resetAttemptState()
        mutationContext = PlayerMutation.SKIP_TO
        val wasPlaying = player.playWhenReady
        val willRefresh =
            trackSourceManager.needsProactiveRefresh(index, logicalSources.getOrNull(index)) != null
        if (willRefresh) {
            player.pause()
        }
        player.seekToDefaultPosition(index)
        if (
            requestProactiveRefreshIfNeeded(index, resumePositionMs = 0L, wasPlaying = wasPlaying)
        ) {
            return
        }
        if (player.playbackState == Player.STATE_IDLE) player.prepare()
    }

    var loopMode: LoopMode
        get() = currentLoopMode
        set(value) {
            if (currentLoopMode == value) return
            val previous = currentLoopMode
            currentLoopMode = value
            if (value != LoopMode.AUTOPLAY) autoplayManager.cancel(player)
            player.repeatMode =
                when (value) {
                    LoopMode.TRACK -> Player.REPEAT_MODE_ONE
                    LoopMode.QUEUE -> Player.REPEAT_MODE_ALL
                    LoopMode.NONE,
                    LoopMode.AUTOPLAY -> Player.REPEAT_MODE_OFF
                }
            emitEvent(TrackPlayerEvent.RepeatModeChanged(value))
            if (value == LoopMode.AUTOPLAY && previous != LoopMode.AUTOPLAY) evaluateAutoplay()
        }

    fun setVolume(volume: Float) {
        val clamped = volume.coerceIn(0f, 1f)
        if (player.volume == clamped) return
        player.volume = clamped
    }

    fun setPlaybackRate(rate: Float) {
        val clamped = rate.coerceIn(0.1f, 2.0f)
        if (player.playbackParameters.speed == clamped) return
        player.setPlaybackSpeed(clamped)
    }

    fun setShuffleMode(enabled: Boolean) {
        withQueueMutation {
            autoplayManager.cancel(player)
            player.shuffleModeEnabled = enabled
            autoplayManager.bumpQueueVersion()
            emitEvent(
                TrackPlayerEvent.ShuffleModeChanged(
                    isShuffleEnabled = enabled,
                    playbackOrder = getPlaybackOrderSnapshot(),
                )
            )
            evaluateAutoplay()
        }
    }

    fun reshuffle(order: List<Int>?) {
        val count = logicalSources.size
        if (count == 0) return
        withQueueMutation {
            autoplayManager.cancel(player)
            val valid = order?.filter { it in 0 until count }?.distinct()
            val newOrder =
                if (valid != null && valid.size == count && order.size == count) {
                    valid.toIntArray()
                } else {
                    val currentIdx = player.currentMediaItemIndex
                    val remaining = (0 until count).filter { it != currentIdx }.shuffled()
                    (if (currentIdx in 0 until count) listOf(currentIdx) + remaining else remaining)
                        .toIntArray()
                }
            player.setShuffleOrder(ShuffleOrder.DefaultShuffleOrder(newOrder, Random().nextLong()))
            player.shuffleModeEnabled = true
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.RESHUFFLE)
            emitEvent(
                TrackPlayerEvent.ShuffleModeChanged(
                    isShuffleEnabled = true,
                    playbackOrder = getPlaybackOrderSnapshot(),
                )
            )
            evaluateAutoplay()
        }
    }

    fun addTracks(sources: List<AudioSource>) =
        insertTracks(logicalSources.size, sources, QueueChangedReason.ADD)

    fun insertTracks(
        index: Int,
        sources: List<AudioSource>,
        reason: QueueChangedReason = QueueChangedReason.INSERT,
    ) {
        if (sources.isEmpty()) return
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            val target = index.coerceIn(0, logicalSources.size)
            val items = sources.mapNotNull { createMediaItemForSource?.invoke(it) }
            if (items.isEmpty()) return@withQueueMutation
            cancelTrackSourceIfFrom(target)
            val wasEmpty = logicalSources.isEmpty()
            logicalSources.addAll(
                target,
                items.mapNotNull { it.localConfiguration?.tag as? AudioSource },
            )
            player.addMediaItems(target, items)
            if (
                wasEmpty ||
                    player.playbackState == Player.STATE_IDLE ||
                    player.playbackState == Player.STATE_ENDED
            ) {
                player.prepare()
            }
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(reason)
            if (wasEmpty) {
                previousMediaItemIndex = 0
                previousMediaItemId = logicalSources[0].id ?: logicalSources[0].uri
                emitTrackChanged(0, TrackChangedReason.SKIPPED_TO)
                evaluateAutoplay()
            } else {
                syncActiveTrackAfterMutation(TrackChangedReason.MOVED)
            }
        }
    }

    fun removeTracks(fromIndex: Int, toIndex: Int) {
        if (fromIndex !in logicalSources.indices || toIndex <= fromIndex) return
        val safeTo = toIndex.coerceAtMost(logicalSources.size)
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            cancelTrackSourceIfFrom(fromIndex)
            logicalSources.subList(fromIndex, safeTo).clear()
            if (logicalSources.isEmpty()) {
                reporter.clearErrorState()
                player.stop()
            }
            player.removeMediaItems(fromIndex, safeTo)
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.REMOVE)
            syncActiveTrackAfterMutation(TrackChangedReason.REMOVED)
        }
    }

    fun replaceTracks(fromIndex: Int, toIndex: Int, newSources: List<AudioSource>) {
        if (fromIndex !in 0..logicalSources.size || toIndex < fromIndex) return
        val safeTo = toIndex.coerceAtMost(logicalSources.size)
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            cancelTrackSourceIfFrom(fromIndex)
            val replacedCurrent = previousMediaItemIndex in fromIndex until safeTo
            val items = newSources.mapNotNull { createMediaItemForSource?.invoke(it) }
            logicalSources.subList(fromIndex, safeTo).clear()
            logicalSources.addAll(
                fromIndex,
                items.mapNotNull { it.localConfiguration?.tag as? AudioSource },
            )
            player.replaceMediaItems(fromIndex, safeTo, items)
            if (
                player.playbackState == Player.STATE_IDLE ||
                    player.playbackState == Player.STATE_ENDED
            ) {
                player.prepare()
            }
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.REPLACE)
            syncActiveTrackAfterMutation(TrackChangedReason.REPLACED, forceEmit = replacedCurrent)
        }
    }

    private fun syncActiveTrackAfterMutation(
        reason: TrackChangedReason,
        forceEmit: Boolean = false,
    ) {
        if (logicalSources.isEmpty()) {
            sleepTimerManager.clear()
            reporter.clearErrorState()
            player.stop()
            resetActiveTrack()
            reporter.emitIsPlayingIfChanged(false)
            reporter.sendPlaybackStateUpdate()
            reporter.sendProgressUpdate()
            return
        }
        val newIdx = player.currentMediaItemIndex.takeIf { it in logicalSources.indices } ?: 0
        val newId = logicalSources.getOrNull(newIdx)?.let { it.id ?: it.uri }
        val activeChanged =
            forceEmit || newIdx != previousMediaItemIndex || newId != previousMediaItemId
        if (activeChanged) {
            previousMediaItemIndex = newIdx
            previousMediaItemId = newId
            // If removing/replacing the active item dropped ExoPlayer to STATE_ENDED or STATE_IDLE
            // (e.g. after an error), seek to the fallback track so duration/position reset cleanly.
            if (
                player.playbackState == Player.STATE_ENDED ||
                    player.playbackState == Player.STATE_IDLE
            ) {
                player.seekToDefaultPosition(newIdx)
                if (player.playbackState == Player.STATE_IDLE) {
                    player.prepare()
                }
            }
            emitTrackChanged(newIdx, reason)
            reporter.sendProgressUpdate()
        }
        evaluateAutoplay()
    }

    fun moveTrack(fromIndex: Int, toIndex: Int) {
        if (fromIndex !in logicalSources.indices) return
        val target = toIndex.coerceIn(0, logicalSources.lastIndex)
        if (fromIndex == target) return
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            cancelTrackSourceIfInRange(minOf(fromIndex, target), maxOf(fromIndex, target))
            logicalSources.add(target, logicalSources.removeAt(fromIndex))
            player.moveMediaItem(fromIndex, target)
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.MOVE)
            syncActiveTrackAfterMutation(TrackChangedReason.MOVED)
        }
    }

    fun setQueue(sources: List<AudioSource>, options: SetQueueOptions? = null) {
        val startPlaying = options?.startPlaying == true
        val explicitStartIndex = options?.startIndex
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            trackSourceManager.cancel()
            trackSourceManager.resetAttemptState()
            val items = sources.mapNotNull { createMediaItemForSource?.invoke(it) }
            val validSources = items.mapNotNull { it.localConfiguration?.tag as? AudioSource }
            val reason =
                if (validSources.isEmpty()) QueueChangedReason.CLEAR
                else if (logicalSources.isEmpty()) QueueChangedReason.ADD
                else QueueChangedReason.REPLACE
            logicalSources.clear()
            logicalSources.addAll(validSources)
            // Flush any previously preloaded periods and audio renderer buffers before installing
            // the new queue.
            player.stop()
            player.clearMediaItems()
            autoplayManager.bumpQueueVersion()
            if (validSources.isNotEmpty()) {
                val targetIndex = explicitStartIndex?.coerceIn(0, validSources.lastIndex)
                if (targetIndex != null) {
                    player.setMediaItems(items, targetIndex, C.TIME_UNSET)
                    if (player.shuffleModeEnabled) {
                        val remaining = validSources.indices.filter { it != targetIndex }.shuffled()
                        player.setShuffleOrder(
                            ShuffleOrder.DefaultShuffleOrder(
                                (listOf(targetIndex) + remaining).toIntArray(),
                                Random().nextLong(),
                            )
                        )
                    }
                } else {
                    // Media3's setMediaItems(..., resetPosition = true) selects
                    // getFirstWindowIndex(true) when shuffled.
                    player.setMediaItems(items, true)
                }
                val startIndex =
                    targetIndex
                        ?: player.currentMediaItemIndex.takeIf { it in validSources.indices }
                        ?: 0
                previousMediaItemIndex = startIndex
                previousMediaItemId = validSources[startIndex].id ?: validSources[startIndex].uri
                emitQueueChanged(reason, currentIndexOverride = startIndex)
                emitTrackChanged(startIndex, TrackChangedReason.SKIPPED_TO)
                if (
                    requestProactiveRefreshIfNeeded(
                        index = startIndex,
                        resumePositionMs = 0L,
                        wasPlaying = startPlaying,
                    )
                ) {
                    return@withQueueMutation
                }
                player.playWhenReady = startPlaying
                player.prepare()
                evaluateAutoplay()
            } else {
                clearSleepTimer()
                player.playWhenReady = false
                resetActiveTrack()
                emitQueueChanged(QueueChangedReason.CLEAR, currentIndexOverride = -1)
            }
        }
    }

    fun clear() {
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            trackSourceManager.cancel()
            trackSourceManager.resetAttemptState()
            clearSleepTimer()
            player.stop()
            logicalSources.clear()
            player.clearMediaItems()
            resetActiveTrack()
            playbackSessionActive = false
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.CLEAR)
        }
    }

    fun setAutoplayTrack(requestId: String, source: AudioSource?) =
        autoplayManager.setAutoplayTrack(requestId, source, player)

    fun setTrackSourceListenerEnabled(enabled: Boolean) {
        trackSourceManager.hasListener = enabled
        if (!enabled) {
            trackSourceManager.cancel()
        }
    }

    fun resolveTrackSource(requestId: String, patch: TrackSourcePatch?) =
        trackSourceManager.resolve(requestId, patch)

    private fun cancelTrackSourceIfFrom(fromIndex: Int) {
        val pending = trackSourceManager.pending ?: return
        if (pending.index >= fromIndex) {
            trackSourceManager.cancel()
            trackSourceManager.resetAttemptState()
        }
    }

    private fun cancelTrackSourceIfInRange(low: Int, high: Int) {
        val pending = trackSourceManager.pending ?: return
        if (pending.index in low..high) {
            trackSourceManager.cancel()
            trackSourceManager.resetAttemptState()
        }
    }

    fun setSleepTimer(durationSeconds: Double) {
        sleepTimerManager.startDuration(durationSeconds)
    }

    fun setSleepTimerTracks(count: Int) {
        sleepTimerManager.startTracks(count)
    }

    fun clearSleepTimer() {
        sleepTimerManager.clear()
    }

    override fun assignBasicMediaSession() {
        mediaSession.release()
        val ctx = appContext.reactContext ?: return
        mediaSession = buildBasicMediaSession(ctx, player) { play() }
    }

    fun destroy() {
        clearSleepTimer()
        autoplayManager.release()
        trackSourceManager.cancel()
        serviceConnection.release()
        if (isActiveForLockScreen) {
            serviceConnection.playbackServiceBinder?.service?.unregisterPlayable()
        }
        mediaSession.release()
        reporter.release()
        player.release()
    }

    private fun handleMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        if (suppressTrackTransition) {
            return
        }
        if (
            logicalSources.isNotEmpty() &&
                (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ||
                    reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT)
        ) {
            sleepTimerManager.onTrackCompleted(hasNextOrRepeat = true)
        }
        val newPlayerIndex = player.currentMediaItemIndex
        if (
            autoplayManager.isStagedItem(newPlayerIndex) ||
                autoplayManager.isStagedMediaItem(mediaItem)
        ) {
            icyMetadataManager.reset()
            autoplayManager.onStagedItemTransitioned()
            mutationContext = PlayerMutation.NONE
            return
        }

        val currentIndex = newPlayerIndex.takeIf { it in logicalSources.indices } ?: -1
        val currentId =
            logicalSources.getOrNull(currentIndex)?.id
                ?: mediaItem?.localConfiguration?.uri?.toString()
        if (currentIndex != previousMediaItemIndex || currentId != previousMediaItemId) {
            icyMetadataManager.reset()
            val reason =
                when {
                    pendingAutoplayTransitionIndex != C.INDEX_UNSET &&
                        currentIndex == pendingAutoplayTransitionIndex -> {
                        pendingAutoplayTransitionIndex = C.INDEX_UNSET
                        TrackChangedReason.AUTOPLAY
                    }
                    reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ->
                        TrackChangedReason.COMPLETED
                    reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT ->
                        TrackChangedReason.REPEATED
                    reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK ->
                        when (mutationContext) {
                            PlayerMutation.NEXT -> TrackChangedReason.SKIPPED_NEXT
                            PlayerMutation.PREVIOUS -> TrackChangedReason.SKIPPED_PREVIOUS
                            else -> TrackChangedReason.SKIPPED_TO
                        }
                    reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED ->
                        TrackChangedReason.REMOVED
                    else -> TrackChangedReason.COMPLETED
                }
            previousMediaItemIndex = currentIndex
            previousMediaItemId = currentId
            if (currentIndex >= 0) {
                trackSourceManager.resetAttemptState()
                emitTrackChanged(currentIndex, reason)
                val wasPlaying = player.playWhenReady
                if (
                    !requestProactiveRefreshIfNeeded(
                        index = currentIndex,
                        resumePositionMs = 0L,
                        wasPlaying = wasPlaying,
                    )
                ) {
                    if (
                        reason != TrackChangedReason.COMPLETED &&
                            reason != TrackChangedReason.AUTOPLAY
                    ) {
                        autoplayManager.bumpQueueVersion()
                    }
                    evaluateAutoplay()
                }
            }
        }
        mutationContext = PlayerMutation.NONE
    }

    private fun handlePlaybackEnded() {
        if (!playbackSessionActive || suppressPlaybackEnded || logicalSources.isEmpty()) return
        val hasAutoplayFallback =
            currentLoopMode == LoopMode.AUTOPLAY &&
                (autoplayManager.state == AutoplayManager.State.PRELOADING ||
                    autoplayManager.state == AutoplayManager.State.STAGED)
        if (sleepTimerManager.onTrackCompleted(hasNextOrRepeat = hasAutoplayFallback)) {
            playbackSessionActive = false
            return
        }
        if (currentLoopMode == LoopMode.AUTOPLAY && autoplayManager.onQueueEndedFallback(player))
            return
        playbackSessionActive = false
        emitEvent(TrackPlayerEvent.PlaybackEnded(currentTrackIndex))
    }

    private fun isLastInPlaybackOrder(): Boolean {
        val idx = player.currentMediaItemIndex
        val timeline = player.currentTimeline
        if (timeline.isEmpty || idx !in logicalSources.indices) return false
        val next =
            timeline.getNextWindowIndex(idx, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled)
        return next == C.INDEX_UNSET || autoplayManager.isStagedItem(next)
    }

    private fun evaluateAutoplay() {
        val idx = currentTrackIndex
        autoplayManager.onTrackOrOrderChanged(
            player = player,
            currentIndex = idx,
            currentTrack = logicalSources.getOrNull(idx),
            isLastInPlaybackOrder = isLastInPlaybackOrder(),
            loopMode = currentLoopMode,
        )
    }

    private fun requestProactiveRefreshIfNeeded(
        index: Int,
        resumePositionMs: Long,
        wasPlaying: Boolean,
    ): Boolean {
        val refreshReason =
            trackSourceManager.needsProactiveRefresh(index, logicalSources.getOrNull(index))
                ?: return false
        player.pause()
        trackSourceManager.request(
            index = index,
            reason = refreshReason,
            resumePositionMs = resumePositionMs,
            wasPlaying = wasPlaying,
        )
        return true
    }

    private fun resetActiveTrack() {
        previousMediaItemIndex = -1
        previousMediaItemId = null
    }

    private fun withQueueMutation(suppressTransition: Boolean = false, action: () -> Unit) {
        val previousPreload = player.preloadConfiguration
        val previousSuppressTransition = suppressTrackTransition
        suppressPlaybackEnded = true
        suppressTrackTransition = suppressTransition
        // Disable background preloading during timeline mutations to prevent orphaned periods
        // playing old audio.
        player.preloadConfiguration = ExoPlayer.PreloadConfiguration.DEFAULT
        try {
            action()
        } finally {
            player.preloadConfiguration = previousPreload
            suppressTrackTransition = previousSuppressTransition
            suppressPlaybackEnded = false
            mutationContext = PlayerMutation.NONE
        }
    }

    private fun getPlaybackOrderSnapshot(): List<Int> {
        val timeline = player.currentTimeline
        if (timeline.isEmpty || logicalSources.isEmpty()) return emptyList()
        return buildList {
            var windowIndex = timeline.getFirstWindowIndex(player.shuffleModeEnabled)
            while (windowIndex != C.INDEX_UNSET) {
                if (
                    windowIndex in logicalSources.indices &&
                        !autoplayManager.isStagedItem(windowIndex)
                ) {
                    add(windowIndex)
                }
                windowIndex =
                    timeline.getNextWindowIndex(
                        windowIndex,
                        Player.REPEAT_MODE_OFF,
                        player.shuffleModeEnabled,
                    )
            }
        }
    }

    private fun emitQueueChanged(reason: QueueChangedReason, currentIndexOverride: Int? = null) {
        val activeIdx =
            currentIndexOverride
                ?: if (logicalSources.isEmpty()) -1
                else player.currentMediaItemIndex.takeIf { it in logicalSources.indices } ?: 0
        emitEvent(
            TrackPlayerEvent.QueueChanged(
                tracks = logicalSources.toList(),
                playbackOrder = getPlaybackOrderSnapshot(),
                currentIndex = activeIdx,
                reason = reason,
            )
        )
    }

    private fun emitTrackChanged(currentIndex: Int, reason: TrackChangedReason) {
        emitEvent(TrackPlayerEvent.TrackChanged(track = currentIndex, reason = reason))
        val source = logicalSources.getOrNull(currentIndex) ?: return
        val trackMeta = Metadata(source.title, source.artist, source.album, source.artwork)
        metadata = trackMeta
        if (isActiveForLockScreen) {
            serviceConnection.playbackServiceBinder?.service?.setPlayableMetadata(this, trackMeta)
        }
        emitMetadataChanged(trackMeta)
    }

    private fun emitMetadataChanged(meta: Metadata) {
        emitEvent(TrackPlayerEvent.MetadataChanged(meta))
    }

    companion object {
        private val DEFAULT_PRELOAD_CONFIG = ExoPlayer.PreloadConfiguration(5_000_000L)
    }
}
