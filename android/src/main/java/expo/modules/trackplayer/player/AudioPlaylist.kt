package expo.modules.trackplayer.player

import android.content.Context
import android.net.Uri
import androidx.core.net.toUri
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.HeartRating
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.cache.Cache
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ShuffleOrder
import androidx.media3.exoplayer.source.preload.DefaultPreloadManager
import androidx.media3.exoplayer.source.preload.MediaSourceFactorySupplier
import androidx.media3.exoplayer.source.preload.TargetPreloadStatusControl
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
import expo.modules.trackplayer.models.SetQueueOptions
import expo.modules.trackplayer.models.SetupOptions
import expo.modules.trackplayer.models.TrackChangedReason
import expo.modules.trackplayer.models.TrackPlayerEvent
import expo.modules.trackplayer.models.TrackSourcePatch
import expo.modules.trackplayer.models.TrackSourceRequestReason
import expo.modules.trackplayer.service.AudioPlaybackServiceConnection
import expo.modules.trackplayer.utils.ResourceUtils
import expo.modules.trackplayer.utils.StreamMetadataExtractor
import expo.modules.trackplayer.utils.TrackMediaSourceFactory
import java.lang.ref.WeakReference
import java.util.Random
import java.util.UUID

private enum class PlayerMutation {
    NONE,
    NEXT,
    PREVIOUS,
    SKIP_TO,
}

@UnstableApi
internal class AudioPlaylist(
    context: Context,
    appContext: AppContext,
    dataSourceFactory: DataSource.Factory,
    updateIntervalMs: Long = 500L,
    options: SetupOptions? = null,
    internal val emitEvent: (TrackPlayerEvent) -> Unit,
) {
    private val appCtx = context.applicationContext ?: context
    private val mediaSourceFactory = TrackMediaSourceFactory(appCtx, dataSourceFactory)
    private val shuffleRandom = Random()

    // Share one DefaultPreloadManager.Builder between PreloadManager and ExoPlayer (required by
    // Media3).
    private val preloadManagerBuilder =
        DefaultPreloadManager.Builder(
                appCtx,
                TargetPreloadStatusControl<Int, DefaultPreloadManager.PreloadStatus> { _ ->
                    DefaultPreloadManager.PreloadStatus.specifiedRangeLoaded(
                        AutoplayManager.PRELOAD_DURATION_MS
                    )
                },
            )
            .setMediaSourceFactorySupplier(
                object : MediaSourceFactorySupplier {
                    override fun get(): MediaSource.Factory = mediaSourceFactory

                    override fun setCache(cache: Cache?): MediaSourceFactorySupplier = this

                    override fun setDataSourceFactory(
                        dataSourceFactory: DataSource.Factory?
                    ): MediaSourceFactorySupplier = this
                }
            )

    private val preloadManager: DefaultPreloadManager = preloadManagerBuilder.build()

    val player: ExoPlayer =
        preloadManagerBuilder.buildExoPlayer(
            ExoPlayer.Builder(appCtx)
                .setLooper(appCtx.mainLooper)
                .setMediaSourceFactory(mediaSourceFactory)
                .setWakeMode(C.WAKE_MODE_NETWORK)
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

    private val logicalSources = mutableListOf<AudioSource>()

    private var currentLoopMode = LoopMode.NONE
    private var previousMediaItemIndex = -1
    private var previousSourceRef: AudioSource? = null
    private var previousMediaItemId: String? = null
    private var playbackSessionActive = false
    private var suppressPlaybackEnded = false
    private var suppressTrackTransition = false
    private var suppressTransitionProactiveRefresh = false
    private var suppressShuffleEvent = false
    private var mutationContext = PlayerMutation.NONE

    private val sleepTimerManager: SleepTimerManager =
        SleepTimerManager(
            onPause = { player.pause() },
            onPauseAtEndChanged = { shouldPause -> player.pauseAtEndOfMediaItems = shouldPause },
            onStateChanged = { timer -> emitEvent(TrackPlayerEvent.SleepTimerChanged(timer)) },
            onTriggered = { mode -> emitEvent(TrackPlayerEvent.SleepTimerComplete(mode)) },
        )

    var isActiveForLockScreen = false
    var metadata: Metadata? = null
    var remoteControlConfig: RemoteControlConfig? = null
    val serviceConnection = AudioPlaybackServiceConnection(WeakReference(this), appContext, appCtx)

    val isLive: Boolean
        get() = logicalSources.getOrNull(currentTrackIndex)?.isLive == true

    val isCurrentFavorite: Boolean
        get() = logicalSources.getOrNull(currentTrackIndex)?.isFavorite == true

    val supportsNextTrack: Boolean
        get() =
            player.hasNextMediaItem() ||
                (currentLoopMode == LoopMode.AUTOPLAY && logicalSources.isNotEmpty())

    val supportsPreviousTrack: Boolean
        get() = player.hasPreviousMediaItem() || logicalSources.isNotEmpty()

    val currentTrackIndex: Int
        get() = player.currentMediaItemIndex.takeIf { it in logicalSources.indices } ?: -1

    private val reporter: PlayerEventReporter =
        PlayerEventReporter(
            player = player,
            updateIntervalMs = updateIntervalMs,
            emitEvent = emitEvent,
            getCurrentSource = { logicalSources.getOrNull(currentTrackIndex) },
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
                if (!suppressShuffleEvent) {
                    emitEvent(
                        TrackPlayerEvent.ShuffleModeChanged(
                            isShuffleEnabled = enabled,
                            playbackOrder = getPlaybackOrderSnapshot(),
                        )
                    )
                }
            },
            isSourceRequestPending = { trackSourceManager.pending != null },
            onPlayWhenReadyEndOfMediaItem = {
                val hasAutoplay = hasAutoplayContinuation()
                val hasNextOrRepeat =
                    player.hasNextMediaItem() ||
                        currentLoopMode == LoopMode.TRACK ||
                        currentLoopMode == LoopMode.QUEUE ||
                        (currentLoopMode == LoopMode.AUTOPLAY && hasAutoplay)
                if (
                    sleepTimerManager.onTrackCompleted(hasNextOrRepeat = hasNextOrRepeat) &&
                        !hasNextOrRepeat
                ) {
                    playbackSessionActive = false
                    emitEvent(TrackPlayerEvent.PlaybackEnded(currentTrackIndex))
                }
            },
            onPlayerErrorIntercept = { error, code, message ->
                val idx = currentTrackIndex
                val source = logicalSources.getOrNull(idx)
                if (trackSourceManager.pending?.index == idx) {
                    true
                } else if (
                    TrackSourceManager.isAuthOrGoneHttpError(error) &&
                        trackSourceManager.canRetryError(idx, source)
                ) {
                    trackSourceManager.request(
                        index = idx,
                        reason = TrackSourceRequestReason.ERROR,
                        resumePositionMs = player.currentPosition.coerceAtLeast(0L),
                        wasPlaying = player.playWhenReady,
                        errorCode = code,
                        errorMessage = message,
                        source = source,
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
                if (merged.uri.isNullOrBlank()) {
                    reporter.emitError(
                        PlaybackErrorCode.NETWORK,
                        "Track source URI is missing",
                        req.index,
                    )
                    return@TrackSourceManager
                }
                val newItem = createMediaItem(merged)
                withQueueMutation(suppressTransition = true) {
                    val wasCurrent = req.index == currentTrackIndex
                    if (wasCurrent) {
                        autoplayManager.cancel(player)
                    }
                    val savedShuffleOrder =
                        if (player.shuffleModeEnabled) getPlaybackOrderSnapshot() else null
                    logicalSources[req.index] = merged
                    if (patch.uri != null || patch.expiresAt != null) {
                        trackSourceManager.resetProactiveAttempt(req.index, merged)
                    }
                    player.replaceMediaItems(req.index, req.index + 1, listOf(newItem))
                    restoreShuffleOrder(savedShuffleOrder)
                    if (wasCurrent) {
                        reporter.clearErrorState()
                        previousMediaItemIndex = req.index
                        previousSourceRef = merged
                        previousMediaItemId = merged.id ?: merged.uri
                        if (req.resumePositionMs > 0L) {
                            player.seekTo(req.index, req.resumePositionMs)
                        } else {
                            player.seekToDefaultPosition(req.index)
                        }
                        player.prepare()
                        if (req.wasPlaying) {
                            player.play()
                        } else {
                            player.playWhenReady = false
                        }
                        evaluateAutoplay()
                    }
                    emitQueueChanged(
                        QueueChangedReason.REPLACE,
                        currentIndexOverride = if (wasCurrent) req.index else currentTrackIndex,
                    )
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
            createMediaItem = ::createMediaItem,
            emitEvent = emitEvent,
            onPromoteToQueue = { source, _, alreadyStaged ->
                logicalSources.add(source)
                val newIndex = logicalSources.lastIndex
                appendToShuffleTail(newIndex)
                autoplayManager.bumpQueueVersion()
                emitQueueChanged(QueueChangedReason.AUTOPLAY)
                if (alreadyStaged) {
                    previousMediaItemIndex = newIndex
                    previousSourceRef = source
                    previousMediaItemId = source.id ?: source.uri
                    emitTrackChanged(newIndex, TrackChangedReason.AUTOPLAY)
                    if (!requestProactiveRefreshIfNeeded(newIndex, 0L, true)) {
                        evaluateAutoplay()
                    }
                }
            },
            onEmitBufferingForWait = {
                reporter.lastReportedState = PlaybackStateValue.BUFFERING
                emitEvent(TrackPlayerEvent.PlaybackStateChanged(PlaybackStateValue.BUFFERING))
            },
            onWaitEndedWithoutTrack = {
                player.pause()
                playbackSessionActive = false
                reporter.emitIsPlayingIfChanged(false)
                emitEvent(TrackPlayerEvent.PlaybackEnded(currentTrackIndex))
                reporter.lastReportedState = PlaybackStateValue.ENDED
                emitEvent(TrackPlayerEvent.PlaybackStateChanged(PlaybackStateValue.ENDED))
            },
            onStartPromotedTrack = { insertIndex, exoPlayer ->
                val newIndex = logicalSources.lastIndex
                if (newIndex in logicalSources.indices) {
                    previousMediaItemIndex = newIndex
                    previousMediaItemId = logicalSources[newIndex].let { it.id ?: it.uri }
                    emitTrackChanged(newIndex, TrackChangedReason.AUTOPLAY)
                }
                withQueueMutation(suppressTransition = true) {
                    exoPlayer.seekToDefaultPosition(insertIndex)
                }
                if (
                    newIndex !in logicalSources.indices ||
                        !requestProactiveRefreshIfNeeded(newIndex, 0L, true)
                ) {
                    exoPlayer.prepare()
                    exoPlayer.play()
                    evaluateAutoplay()
                }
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

    fun setActiveForLockScreen(meta: Metadata?, options: RemoteControlConfig?) {
        metadata = meta
        remoteControlConfig = options
        isActiveForLockScreen = true
        val binder = serviceConnection.playbackServiceBinder
        if (binder != null) {
            binder.service.setPlayableOptions(this, meta, options)
        } else {
            serviceConnection.bindWithService()
        }
    }

    fun updateLockScreenMetadata(meta: Metadata) {
        metadata = meta
        if (isActiveForLockScreen) {
            serviceConnection.playbackServiceBinder?.service?.setPlayableMetadata(this, meta)
        }
    }

    fun createMediaItem(source: AudioSource): MediaItem {
        val uriString = source.uri.orEmpty()
        val mediaId = source.id?.takeIf { it.isNotEmpty() } ?: "${uriString}#${UUID.randomUUID()}"
        if (uriString.isBlank()) {
            return MediaItem.Builder().setUri(Uri.EMPTY).setMediaId(mediaId).setTag(source).build()
        }
        val uri = uriString.toUri()
        val baseUri =
            if (ResourceUtils.isRawResource(uri)) {
                val name = ResourceUtils.getResourceName(uri, uriString)
                ResourceUtils.getRawResourceURI(appCtx, name)
            } else {
                uri
            }
        val mediaMetadata =
            MediaMetadata.Builder()
                .setTitle(source.title)
                .setArtist(source.artist)
                .setAlbumTitle(source.album)
                .setArtworkUri(source.artwork?.takeIf { it.isNotBlank() }?.toUri())
                .apply { source.isFavorite?.let { setUserRating(HeartRating(it)) } }
                .build()
        return MediaItem.Builder()
            .setUri(baseUri)
            .setMediaId(mediaId)
            .setMimeType(source.mimeType)
            .setMediaMetadata(mediaMetadata)
            .apply {
                if (source.isLive == true) {
                    setLiveConfiguration(MediaItem.LiveConfiguration.Builder().build())
                }
            }
            .setTag(source)
            .build()
    }

    fun createMediaItems(sources: List<AudioSource>): List<MediaItem> =
        sources.map(::createMediaItem)

    fun adoptBrowseQueue(sources: List<AudioSource>, startIndex: Int) {
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            trackSourceManager.cancel()
            trackSourceManager.resetAttemptState()
            icyMetadataManager.reset()
            reporter.clearErrorState()
            logicalSources.clear()
            logicalSources.addAll(sources)
            previousMediaItemIndex = startIndex
            previousSourceRef = sources.getOrNull(startIndex)
            previousMediaItemId = previousSourceRef?.let { it.id ?: it.uri }
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.REPLACE, currentIndexOverride = startIndex)
            emitTrackChanged(startIndex, TrackChangedReason.SKIPPED_TO)
            evaluateAutoplay()
        }
    }

    fun play() {
        if (logicalSources.isEmpty()) return
        val idx = currentTrackIndex.takeIf { it >= 0 } ?: 0
        trackSourceManager.pending?.let { pending ->
            if (pending.index == idx) {
                pending.wasPlaying = true
                return
            }
        }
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
        player.play()
    }

    fun pause() {
        trackSourceManager.pending?.wasPlaying = false
        player.pause()
    }

    fun seekTo(seconds: Double) {
        val targetMs = (seconds * 1000L).toLong().coerceAtLeast(0L)
        trackSourceManager.pending?.let { pending ->
            if (pending.index == currentTrackIndex) {
                pending.resumePositionMs = targetMs
                return
            }
        }
        player.seekTo(targetMs)
    }

    fun seekForward(intervalSeconds: Double) {
        if (isLive) return
        val deltaMs = (intervalSeconds * 1000.0).toLong().coerceAtLeast(100L)
        val durationMs = player.duration
        val targetMs =
            if (durationMs != C.TIME_UNSET && durationMs > 0L) {
                (player.currentPosition + deltaMs).coerceAtMost(durationMs)
            } else {
                player.currentPosition + deltaMs
            }
        seekTo(targetMs / 1000.0)
    }

    fun seekBackward(intervalSeconds: Double) {
        if (isLive) return
        val deltaMs = (intervalSeconds * 1000.0).toLong().coerceAtLeast(100L)
        seekTo((player.currentPosition - deltaMs).coerceAtLeast(0L) / 1000.0)
    }

    fun stop() {
        trackSourceManager.pending?.let { pending ->
            pending.wasPlaying = false
            pending.resumePositionMs = 0L
        }
        player.pause()
        if (logicalSources.isNotEmpty()) {
            player.seekTo(0L)
            reporter.emitIsPlayingIfChanged(false)
            reporter.sendPlaybackStateUpdate()
            reporter.sendProgressUpdate()
        } else {
            reporter.emitIsPlayingIfChanged(false)
            reporter.sendPlaybackStateUpdate()
        }
    }

    fun next() {
        if (logicalSources.isEmpty()) return
        if (
            currentLoopMode == LoopMode.AUTOPLAY &&
                isLastInPlaybackOrder() &&
                autoplayManager.onManualNext(player)
        ) {
            return
        }
        if (!player.hasNextMediaItem()) return
        val nextIndex = player.nextMediaItemIndex
        val wasPlaying = trackSourceManager.pending?.wasPlaying ?: player.playWhenReady
        trackSourceManager.cancel()
        trackSourceManager.resetAttemptState()
        mutationContext = PlayerMutation.NEXT
        val willRefresh =
            nextIndex in logicalSources.indices &&
                trackSourceManager.needsProactiveRefresh(nextIndex, logicalSources[nextIndex]) !=
                    null
        suppressTransitionProactiveRefresh = willRefresh
        try {
            if (willRefresh) player.pause()
            player.seekToNextMediaItem()
        } finally {
            suppressTransitionProactiveRefresh = false
        }
        if (willRefresh) {
            requestProactiveRefreshIfNeeded(
                nextIndex,
                resumePositionMs = 0L,
                wasPlaying = wasPlaying,
            )
        }
    }

    fun previous() {
        if (logicalSources.isEmpty()) return
        if (!player.hasPreviousMediaItem()) {
            seekTo(0.0)
            return
        }
        val prevIndex = player.previousMediaItemIndex
        val wasPlaying = trackSourceManager.pending?.wasPlaying ?: player.playWhenReady
        autoplayManager.cancel(player)
        trackSourceManager.cancel()
        trackSourceManager.resetAttemptState()
        mutationContext = PlayerMutation.PREVIOUS
        val willRefresh =
            prevIndex in logicalSources.indices &&
                trackSourceManager.needsProactiveRefresh(prevIndex, logicalSources[prevIndex]) !=
                    null
        suppressTransitionProactiveRefresh = willRefresh
        try {
            if (willRefresh) player.pause()
            player.seekToPreviousMediaItem()
        } finally {
            suppressTransitionProactiveRefresh = false
        }
        if (willRefresh) {
            requestProactiveRefreshIfNeeded(
                prevIndex,
                resumePositionMs = 0L,
                wasPlaying = wasPlaying,
            )
        }
    }

    fun skipTo(index: Int) {
        if (index !in logicalSources.indices) return
        val wasPlaying = trackSourceManager.pending?.wasPlaying ?: player.playWhenReady
        autoplayManager.cancel(player)
        trackSourceManager.cancel()
        trackSourceManager.resetAttemptState()
        mutationContext = PlayerMutation.SKIP_TO
        val willRefresh =
            trackSourceManager.needsProactiveRefresh(index, logicalSources.getOrNull(index)) != null
        suppressTransitionProactiveRefresh = willRefresh
        try {
            if (willRefresh) {
                player.pause()
            }
            player.seekToDefaultPosition(index)
        } finally {
            suppressTransitionProactiveRefresh = false
        }
        if (
            willRefresh &&
                requestProactiveRefreshIfNeeded(
                    index,
                    resumePositionMs = 0L,
                    wasPlaying = wasPlaying,
                )
        ) {
            return
        }
        if (
            player.playbackState == Player.STATE_IDLE || player.playbackState == Player.STATE_ENDED
        ) {
            player.prepare()
        }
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
        if (player.shuffleModeEnabled == enabled) return
        withQueueMutation {
            autoplayManager.cancel(player)
            suppressShuffleEvent = true
            try {
                player.shuffleModeEnabled = enabled
            } finally {
                suppressShuffleEvent = false
            }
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
                    val remaining =
                        (0 until count).filter { it != currentIdx }.shuffled(shuffleRandom)
                    (if (currentIdx in 0 until count) listOf(currentIdx) + remaining else remaining)
                        .toIntArray()
                }
            suppressShuffleEvent = true
            try {
                player.setShuffleOrder(
                    ShuffleOrder.DefaultShuffleOrder(newOrder, shuffleRandom.nextLong())
                )
                player.shuffleModeEnabled = true
            } finally {
                suppressShuffleEvent = false
            }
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
            val items = createMediaItems(sources)
            if (items.isEmpty()) return@withQueueMutation
            val pendingWasCurrent = trackSourceManager.pending?.index == previousMediaItemIndex
            val pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?: player.playWhenReady
            cancelTrackSourceIfFrom(target)
            val wasEmpty = logicalSources.isEmpty()
            logicalSources.addAll(target, sources)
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
                previousSourceRef = logicalSources[0]
                previousMediaItemId = logicalSources[0].id ?: logicalSources[0].uri
                emitTrackChanged(0, TrackChangedReason.SKIPPED_TO)
                if (!requestProactiveRefreshIfNeeded(0, 0L, false)) {
                    evaluateAutoplay()
                }
            } else {
                syncActiveTrackAfterMutation(
                    TrackChangedReason.MOVED,
                    retryPendingRefresh = pendingWasCurrent && trackSourceManager.pending == null,
                    retryWasPlaying = pendingWasPlaying,
                )
            }
        }
    }

    fun removeTracks(fromIndex: Int, toIndex: Int) {
        if (fromIndex !in logicalSources.indices || toIndex <= fromIndex) return
        val safeTo = toIndex.coerceAtMost(logicalSources.size)
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            val pendingWasCurrent = trackSourceManager.pending?.index == previousMediaItemIndex
            val pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?: player.playWhenReady
            cancelTrackSourceIfFrom(fromIndex)
            logicalSources.subList(fromIndex, safeTo).clear()
            if (logicalSources.isEmpty()) {
                reporter.clearErrorState()
                player.playWhenReady = false
                player.stop()
            }
            player.removeMediaItems(fromIndex, safeTo)
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.REMOVE)
            syncActiveTrackAfterMutation(
                TrackChangedReason.REMOVED,
                retryPendingRefresh = pendingWasCurrent && trackSourceManager.pending == null,
                retryWasPlaying = pendingWasPlaying,
            )
        }
    }

    fun replaceTracks(fromIndex: Int, toIndex: Int, newSources: List<AudioSource>) {
        if (fromIndex !in 0..logicalSources.size || toIndex < fromIndex) return
        val safeTo = toIndex.coerceAtMost(logicalSources.size)
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            val pendingWasCurrent = trackSourceManager.pending?.index == previousMediaItemIndex
            val pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?: player.playWhenReady
            cancelTrackSourceIfFrom(fromIndex)
            val replacedCurrent = previousMediaItemIndex in fromIndex until safeTo
            val targetCurrentIdx = previousMediaItemIndex
            val items = createMediaItems(newSources)
            logicalSources.subList(fromIndex, safeTo).clear()
            logicalSources.addAll(fromIndex, newSources)
            player.replaceMediaItems(fromIndex, safeTo, items)
            if (replacedCurrent && targetCurrentIdx in fromIndex until (fromIndex + items.size)) {
                player.seekToDefaultPosition(targetCurrentIdx)
            }
            if (
                player.playbackState == Player.STATE_IDLE ||
                    player.playbackState == Player.STATE_ENDED
            ) {
                player.prepare()
            }
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.REPLACE)
            syncActiveTrackAfterMutation(
                TrackChangedReason.REPLACED,
                forceEmit = replacedCurrent,
                retryPendingRefresh = pendingWasCurrent && trackSourceManager.pending == null,
                retryWasPlaying = pendingWasPlaying,
            )
        }
    }

    private fun syncActiveTrackAfterMutation(
        reason: TrackChangedReason,
        forceEmit: Boolean = false,
        retryPendingRefresh: Boolean = false,
        retryWasPlaying: Boolean = false,
    ) {
        if (logicalSources.isEmpty()) {
            sleepTimerManager.clear()
            icyMetadataManager.reset()
            reporter.clearErrorState()
            player.playWhenReady = false
            player.stop()
            resetActiveTrack()
            reporter.emitIsPlayingIfChanged(false)
            reporter.sendPlaybackStateUpdate()
            reporter.sendProgressUpdate()
            return
        }
        val newIdx = player.currentMediaItemIndex.takeIf { it in logicalSources.indices } ?: 0
        val newSource = logicalSources.getOrNull(newIdx)
        val newId = newSource?.let { it.id ?: it.uri }
        val plan =
            computeMutationSyncPlan(
                forceEmit = forceEmit,
                previousSourceRef = previousSourceRef,
                previousIndex = previousMediaItemIndex,
                previousId = previousMediaItemId,
                newSource = newSource,
                newIndex = newIdx,
                newId = newId,
                retryPendingRefresh = retryPendingRefresh,
            )
        if (plan.sameTrackShifted) {
            // Same track remained active (index may have shifted); keep ICY/track state intact
            // but still retry cancelled refreshes and re-evaluate autoplay.
            previousMediaItemIndex = newIdx
        }
        val activeChanged = plan.activeChanged
        if (activeChanged) {
            icyMetadataManager.reset()
            previousMediaItemIndex = newIdx
            previousSourceRef = newSource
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
        if (
            plan.shouldRetryRefresh && requestProactiveRefreshIfNeeded(newIdx, 0L, retryWasPlaying)
        ) {
            return
        }
        if (plan.shouldEvaluateAutoplay) {
            evaluateAutoplay()
        }
    }

    fun moveTrack(fromIndex: Int, toIndex: Int) {
        if (fromIndex !in logicalSources.indices) return
        val target = toIndex.coerceIn(0, logicalSources.lastIndex)
        if (fromIndex == target) return
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            val pendingWasCurrent = trackSourceManager.pending?.index == previousMediaItemIndex
            val pendingWasPlaying = trackSourceManager.pending?.wasPlaying ?: player.playWhenReady
            cancelTrackSourceIfInRange(minOf(fromIndex, target), maxOf(fromIndex, target))
            logicalSources.add(target, logicalSources.removeAt(fromIndex))
            player.moveMediaItem(fromIndex, target)
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.MOVE)
            syncActiveTrackAfterMutation(
                TrackChangedReason.MOVED,
                retryPendingRefresh = pendingWasCurrent && trackSourceManager.pending == null,
                retryWasPlaying = pendingWasPlaying,
            )
        }
    }

    fun setQueue(sources: List<AudioSource>, options: SetQueueOptions? = null) {
        val startPlaying = options?.startPlaying == true
        val explicitStartIndex = options?.startIndex
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            trackSourceManager.cancel()
            trackSourceManager.resetAttemptState()
            icyMetadataManager.reset()
            reporter.clearErrorState()
            val items = createMediaItems(sources)
            val reason =
                if (sources.isEmpty()) QueueChangedReason.CLEAR
                else if (logicalSources.isEmpty()) QueueChangedReason.ADD
                else QueueChangedReason.REPLACE
            logicalSources.clear()
            logicalSources.addAll(sources)
            // Flush any previously preloaded periods and audio renderer buffers before installing
            // the new queue.
            player.playWhenReady = false
            player.stop()
            player.clearMediaItems()
            autoplayManager.bumpQueueVersion()
            if (sources.isNotEmpty()) {
                val targetIndex = explicitStartIndex?.coerceIn(0, sources.lastIndex)
                if (targetIndex != null) {
                    player.setMediaItems(items, targetIndex, C.TIME_UNSET)
                    if (player.shuffleModeEnabled) {
                        val remaining = sources.indices.filter { it != targetIndex }.shuffled()
                        player.setShuffleOrder(
                            ShuffleOrder.DefaultShuffleOrder(
                                (listOf(targetIndex) + remaining).toIntArray(),
                                shuffleRandom.nextLong(),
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
                        ?: player.currentMediaItemIndex.takeIf { it in sources.indices }
                        ?: 0
                previousMediaItemIndex = startIndex
                previousSourceRef = sources[startIndex]
                previousMediaItemId = sources[startIndex].id ?: sources[startIndex].uri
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
                resetActiveTrack()
                emitQueueChanged(QueueChangedReason.CLEAR, currentIndexOverride = -1)
                reporter.sendProgressUpdate()
            }
        }
    }

    fun clear() {
        withQueueMutation(suppressTransition = true) {
            autoplayManager.cancel(player)
            trackSourceManager.cancel()
            trackSourceManager.resetAttemptState()
            clearSleepTimer()
            icyMetadataManager.reset()
            reporter.clearErrorState()
            player.playWhenReady = false
            player.stop()
            logicalSources.clear()
            player.clearMediaItems()
            resetActiveTrack()
            playbackSessionActive = false
            autoplayManager.bumpQueueVersion()
            emitQueueChanged(QueueChangedReason.CLEAR)
            reporter.sendProgressUpdate()
        }
    }

    fun setAutoplayTrack(requestId: String, source: AudioSource?) =
        autoplayManager.setAutoplayTrack(requestId, source, player)

    fun setTrackSourceListenerEnabled(enabled: Boolean) {
        trackSourceManager.hasListener = enabled
        if (!enabled && trackSourceManager.pending != null) {
            trackSourceManager.cancel()
            reporter.sendPlaybackStateUpdate()
        }
    }

    fun resolveTrackSource(requestId: String, patch: TrackSourcePatch?) =
        trackSourceManager.resolve(requestId, patch)

    private fun cancelTrackSourceIfFrom(fromIndex: Int) = trackSourceManager.cancelIfFrom(fromIndex)

    private fun cancelTrackSourceIfInRange(low: Int, high: Int) =
        trackSourceManager.cancelIfInRange(low, high)

    fun setSleepTimer(durationSeconds: Double) {
        sleepTimerManager.startDuration(durationSeconds)
    }

    fun setSleepTimerTracks(count: Int) {
        sleepTimerManager.startTracks(count)
    }

    fun clearSleepTimer() {
        sleepTimerManager.clear()
    }

    fun destroy() {
        clearSleepTimer()
        trackSourceManager.cancel()
        if (isActiveForLockScreen) {
            serviceConnection.playbackServiceBinder?.service?.unregisterPlayable()
            isActiveForLockScreen = false
        }
        serviceConnection.release()
        reporter.release()
        player.release()
        autoplayManager.release()
    }

    private fun handleMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        if (suppressTrackTransition) {
            return
        }
        val hasAutoplay = hasAutoplayContinuation()
        val hasNextOrRepeat =
            player.hasNextMediaItem() ||
                currentLoopMode == LoopMode.TRACK ||
                currentLoopMode == LoopMode.QUEUE ||
                (currentLoopMode == LoopMode.AUTOPLAY && hasAutoplay)
        if (
            logicalSources.isNotEmpty() &&
                (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ||
                    reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT)
        ) {
            sleepTimerManager.onTrackCompleted(hasNextOrRepeat = hasNextOrRepeat)
        }
        val newPlayerIndex = player.currentMediaItemIndex
        if (
            autoplayManager.isStagedItem(newPlayerIndex) ||
                autoplayManager.isStagedMediaItem(mediaItem)
        ) {
            icyMetadataManager.reset()
            autoplayManager.onStagedItemTransitioned(player)
            mutationContext = PlayerMutation.NONE
            return
        }

        val currentIndex = newPlayerIndex.takeIf { it in logicalSources.indices } ?: -1
        val currentSource = logicalSources.getOrNull(currentIndex)
        val currentId = currentSource?.let { it.id ?: it.uri }
        if (currentIndex != previousMediaItemIndex || currentId != previousMediaItemId) {
            icyMetadataManager.reset()
            val trackChangeReason =
                when {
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
            previousSourceRef = currentSource
            previousMediaItemId = currentId
            if (currentIndex >= 0) {
                trackSourceManager.resetAttemptState()
                emitTrackChanged(currentIndex, trackChangeReason)
                val wasPlaying = player.playWhenReady
                if (
                    suppressTransitionProactiveRefresh ||
                        !requestProactiveRefreshIfNeeded(
                            index = currentIndex,
                            resumePositionMs = 0L,
                            wasPlaying = wasPlaying,
                        )
                ) {
                    if (trackChangeReason != TrackChangedReason.COMPLETED) {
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
        val hasAutoplayContinuation =
            currentLoopMode == LoopMode.AUTOPLAY && hasAutoplayContinuation()
        if (
            sleepTimerManager.onTrackCompleted(hasNextOrRepeat = hasAutoplayContinuation) &&
                hasAutoplayContinuation
        ) {
            autoplayManager.cancel(player)
            playbackSessionActive = false
            return
        }
        if (hasAutoplayContinuation && autoplayManager.onQueueEndedFallback(player)) {
            return
        }
        playbackSessionActive = false
        emitEvent(TrackPlayerEvent.PlaybackEnded(currentTrackIndex))
    }

    private fun hasAutoplayContinuation(): Boolean =
        autoplayManager.state == AutoplayManager.State.PRELOADING ||
            autoplayManager.state == AutoplayManager.State.STAGED ||
            autoplayManager.state == AutoplayManager.State.REQUESTED ||
            autoplayManager.state == AutoplayManager.State.WAITING_FOR_NEXT

    private fun appendToShuffleTail(insertIndex: Int) {
        if (!player.shuffleModeEnabled) return
        val existing = getPlaybackOrderSnapshot().filter { it != insertIndex }
        player.setShuffleOrder(
            ShuffleOrder.DefaultShuffleOrder(
                (existing + insertIndex).toIntArray(),
                shuffleRandom.nextLong(),
            )
        )
    }

    private fun restoreShuffleOrder(order: List<Int>?) {
        if (order == null || !player.shuffleModeEnabled || order.size != logicalSources.size) {
            return
        }
        player.setShuffleOrder(
            ShuffleOrder.DefaultShuffleOrder(order.toIntArray(), shuffleRandom.nextLong())
        )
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
        val source = logicalSources.getOrNull(index)
        val refreshReason = trackSourceManager.needsProactiveRefresh(index, source) ?: return false
        player.pause()
        trackSourceManager.request(
            index = index,
            reason = refreshReason,
            resumePositionMs = resumePositionMs,
            wasPlaying = wasPlaying,
            source = source,
        )
        return true
    }

    private fun resetActiveTrack() {
        previousMediaItemIndex = -1
        previousSourceRef = null
        previousMediaItemId = null
        metadata = null
        if (isActiveForLockScreen) {
            serviceConnection.playbackServiceBinder?.service?.setPlayableMetadata(this, null)
        }
    }

    private fun withQueueMutation(suppressTransition: Boolean = false, action: () -> Unit) {
        val previousSuppressTransition = suppressTrackTransition
        suppressPlaybackEnded = true
        suppressTrackTransition = suppressTransition
        try {
            action()
        } finally {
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
        val trackMeta =
            Metadata(source.title, source.artist, source.album, source.artwork, source.isFavorite)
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
        internal data class MutationSyncPlan(
            val sameTrackShifted: Boolean,
            val activeChanged: Boolean,
            val shouldRetryRefresh: Boolean,
            val shouldEvaluateAutoplay: Boolean,
        )

        internal fun computeMutationSyncPlan(
            forceEmit: Boolean,
            previousSourceRef: AudioSource?,
            previousIndex: Int,
            previousId: String?,
            newSource: AudioSource?,
            newIndex: Int,
            newId: String?,
            retryPendingRefresh: Boolean,
        ): MutationSyncPlan {
            val sameTrackShifted =
                !forceEmit && previousSourceRef != null && newSource === previousSourceRef
            val activeChanged =
                !sameTrackShifted && (forceEmit || newIndex != previousIndex || newId != previousId)
            return MutationSyncPlan(
                sameTrackShifted = sameTrackShifted,
                activeChanged = activeChanged,
                shouldRetryRefresh = activeChanged || retryPendingRefresh,
                shouldEvaluateAutoplay = true,
            )
        }
    }
}
