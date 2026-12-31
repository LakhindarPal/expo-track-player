package expo.modules.trackplayer.service

import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.annotation.OptIn
import androidx.core.net.toUri
import androidx.media3.common.C
import androidx.media3.common.ForwardingSimpleBasePlayer
import androidx.media3.common.HeartRating
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionCommands
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import expo.modules.trackplayer.managers.BrowseTreeRepository
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.Metadata
import expo.modules.trackplayer.models.RemoteCommandType
import expo.modules.trackplayer.models.RemoteControlConfig
import expo.modules.trackplayer.models.TrackPlayerEvent
import expo.modules.trackplayer.player.AudioPlaylist

@OptIn(UnstableApi::class)
class TrackPlayerService : MediaLibraryService() {
    private val binder = AudioPlaybackServiceBinder(this)
    internal var mediaSession: MediaLibrarySession? = null
    internal var sessionPlayer: TrackSessionPlayer? = null
    internal var currentMetadata: Metadata? = null
    internal var currentPlayable: AudioPlaylist? = null
    internal var currentOptions: RemoteControlConfig? = null

    private var playbackListener: Player.Listener? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private val browseTreeListener: () -> Unit = {
        mediaSession?.notifyChildrenChanged(
            BrowseTreeRepository.ROOT_ID,
            BrowseTreeRepository.getChildren(BrowseTreeRepository.ROOT_ID).size,
            null,
        )
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            mainHandler.post(block)
        }
    }

    override fun onCreate() {
        super.onCreate()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this)
                .setChannelId(CHANNEL_ID)
                .setNotificationId(NOTIFICATION_ID)
                .build()
        )
        BrowseTreeRepository.addChangeListener(browseTreeListener)
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = mediaSession?.player
        if (
            player == null ||
                !player.playWhenReady ||
                player.mediaItemCount == 0 ||
                player.playbackState == Player.STATE_ENDED
        ) {
            currentPlayable?.stop()
            stopSelf()
        }
    }

    private fun skipIcon(interval: Double, forward: Boolean): Int =
        when (interval.toInt()) {
            5 -> if (forward) CommandButton.ICON_SKIP_FORWARD_5 else CommandButton.ICON_SKIP_BACK_5
            10 ->
                if (forward) CommandButton.ICON_SKIP_FORWARD_10 else CommandButton.ICON_SKIP_BACK_10
            15 ->
                if (forward) CommandButton.ICON_SKIP_FORWARD_15 else CommandButton.ICON_SKIP_BACK_15
            30 ->
                if (forward) CommandButton.ICON_SKIP_FORWARD_30 else CommandButton.ICON_SKIP_BACK_30
            else -> if (forward) CommandButton.ICON_SKIP_FORWARD else CommandButton.ICON_SKIP_BACK
        }

    internal fun isLive(): Boolean =
        currentOptions?.isLiveStream ?: (currentPlayable?.isLive == true)

    internal fun isFavorite(): Boolean =
        currentMetadata?.isFavorite ?: (currentPlayable?.isCurrentFavorite == true)

    internal fun buildAvailableSessionCommands(base: SessionCommands): SessionCommands =
        if (hasCapability(RemoteCommandType.FAVORITE)) {
            base.buildUpon().add(TOGGLE_FAVORITE_COMMAND).build()
        } else {
            base
        }

    internal fun toggleFavoriteFromRemote() {
        currentPlayable?.emitEvent(TrackPlayerEvent.RemoteFavorite)
    }

    private fun hasCapability(capability: RemoteCommandType): Boolean {
        val caps = currentOptions?.capabilities ?: return true
        return caps.contains(capability)
    }

    internal fun buildAvailablePlayerCommands(base: Player.Commands): Player.Commands {
        val live = isLive()
        return base
            .buildUpon()
            .apply {
                if (live || !hasCapability(RemoteCommandType.SEEK)) {
                    remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
                } else {
                    add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
                }
                if (live || !hasCapability(RemoteCommandType.JUMP_FORWARD)) {
                    remove(Player.COMMAND_SEEK_FORWARD)
                } else {
                    add(Player.COMMAND_SEEK_FORWARD)
                }
                if (live || !hasCapability(RemoteCommandType.JUMP_BACKWARD)) {
                    remove(Player.COMMAND_SEEK_BACK)
                } else {
                    add(Player.COMMAND_SEEK_BACK)
                }
                if (hasCapability(RemoteCommandType.PREVIOUS) && supportsPreviousTrack()) {
                    add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    add(Player.COMMAND_SEEK_TO_PREVIOUS)
                } else {
                    remove(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    remove(Player.COMMAND_SEEK_TO_PREVIOUS)
                }
                if (hasCapability(RemoteCommandType.NEXT) && supportsNextTrack()) {
                    add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    add(Player.COMMAND_SEEK_TO_NEXT)
                } else {
                    remove(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    remove(Player.COMMAND_SEEK_TO_NEXT)
                }
                if (hasCapability(RemoteCommandType.STOP)) {
                    add(Player.COMMAND_STOP)
                } else {
                    remove(Player.COMMAND_STOP)
                }
                if (!hasCapability(RemoteCommandType.PLAY_PAUSE)) {
                    remove(Player.COMMAND_PLAY_PAUSE)
                } else {
                    add(Player.COMMAND_PLAY_PAUSE)
                }
            }
            .build()
    }

    internal fun syncSessionStateAndControllers() {
        sessionPlayer?.refreshState()
        updateSessionLayout()
        val session = mediaSession ?: return
        // Media3 freezes commands returned by onConnect() per controller; push updates explicitly.
        val availableCommands =
            buildAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS)
        val availableSessionCommands =
            buildAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS)
        for (controller in session.connectedControllers) {
            session.setAvailableCommands(
                controller,
                availableSessionCommands,
                availableCommands,
            )
        }
    }

    internal fun updateSessionLayout() {
        val session = mediaSession ?: return
        val playable = currentPlayable ?: return
        val live = isLive()
        val hasPlayPause = hasCapability(RemoteCommandType.PLAY_PAUSE)
        val hasPrev = hasCapability(RemoteCommandType.PREVIOUS) && supportsPreviousTrack()
        val hasNext = hasCapability(RemoteCommandType.NEXT) && supportsNextTrack()
        val hasBack = !live && hasCapability(RemoteCommandType.JUMP_BACKWARD)
        val hasForward = !live && hasCapability(RemoteCommandType.JUMP_FORWARD)
        val hasFavorite = hasCapability(RemoteCommandType.FAVORITE)
        val fav = isFavorite()

        val buttons = buildList {
            if (hasPrev) {
                add(
                    CommandButton.Builder(CommandButton.ICON_PREVIOUS)
                        .setDisplayName("Previous Track")
                        .setPlayerCommand(Player.COMMAND_SEEK_TO_PREVIOUS)
                        .setSlots(CommandButton.SLOT_BACK)
                        .build()
                )
            } else if (hasBack) {
                add(
                    CommandButton.Builder(skipIcon(currentOptions?.backwardInterval ?: 10.0, false))
                        .setDisplayName("Seek Backward")
                        .setPlayerCommand(Player.COMMAND_SEEK_BACK)
                        .setSlots(CommandButton.SLOT_BACK)
                        .build()
                )
            }

            if (hasPlayPause) {
                val showPause = playable.player.playWhenReady
                add(
                    CommandButton.Builder(
                            if (showPause) CommandButton.ICON_PAUSE else CommandButton.ICON_PLAY
                        )
                        .setDisplayName(if (showPause) "Pause" else "Play")
                        .setPlayerCommand(Player.COMMAND_PLAY_PAUSE)
                        .setSlots(CommandButton.SLOT_CENTRAL)
                        .build()
                )
            }

            if (hasNext) {
                add(
                    CommandButton.Builder(CommandButton.ICON_NEXT)
                        .setDisplayName("Next Track")
                        .setPlayerCommand(Player.COMMAND_SEEK_TO_NEXT)
                        .setSlots(CommandButton.SLOT_FORWARD)
                        .build()
                )
            } else if (hasForward) {
                add(
                    CommandButton.Builder(skipIcon(currentOptions?.forwardInterval ?: 10.0, true))
                        .setDisplayName("Seek Forward")
                        .setPlayerCommand(Player.COMMAND_SEEK_FORWARD)
                        .setSlots(CommandButton.SLOT_FORWARD)
                        .build()
                )
            }

            if (hasPrev && hasBack) {
                add(
                    CommandButton.Builder(skipIcon(currentOptions?.backwardInterval ?: 10.0, false))
                        .setDisplayName("Seek Backward")
                        .setPlayerCommand(Player.COMMAND_SEEK_BACK)
                        .setSlots(CommandButton.SLOT_OVERFLOW)
                        .build()
                )
            }
            if (hasNext && hasForward) {
                add(
                    CommandButton.Builder(skipIcon(currentOptions?.forwardInterval ?: 10.0, true))
                        .setDisplayName("Seek Forward")
                        .setPlayerCommand(Player.COMMAND_SEEK_FORWARD)
                        .setSlots(CommandButton.SLOT_OVERFLOW)
                        .build()
                )
            }

            if (hasFavorite) {
                add(
                    CommandButton.Builder(
                            if (fav) CommandButton.ICON_HEART_FILLED
                            else CommandButton.ICON_HEART_UNFILLED
                        )
                        .setDisplayName(if (fav) "Remove from Favorites" else "Add to Favorites")
                        .setSessionCommand(TOGGLE_FAVORITE_COMMAND)
                        .setSlots(CommandButton.SLOT_OVERFLOW)
                        .build()
                )
            }
        }

        session.setMediaButtonPreferences(buttons)
    }

    internal inner class TrackSessionPlayer(private val playlist: AudioPlaylist) :
        ForwardingSimpleBasePlayer(playlist.player) {

        fun refreshState() = invalidateState()

        override fun getState(): State {
            val base = super.getState()
            val overrideMeta = currentMetadata
            val mergedMeta =
                if (overrideMeta != null) {
                    val itemMeta =
                        if (base.currentMediaItemIndex in 0 until base.playlist.size) {
                            base.playlist[base.currentMediaItemIndex].mediaMetadata
                                ?: MediaMetadata.EMPTY
                        } else {
                            MediaMetadata.EMPTY
                        }
                    itemMeta
                        .buildUpon()
                        .apply {
                            overrideMeta.title?.let(::setTitle)
                            overrideMeta.artist?.let(::setArtist)
                            overrideMeta.album?.let(::setAlbumTitle)
                            overrideMeta.artwork
                                ?.takeIf { it.isNotBlank() }
                                ?.let { setArtworkUri(it.toUri()) }
                            overrideMeta.isFavorite?.let { setUserRating(HeartRating(it)) }
                        }
                        .build()
                } else {
                    null
                }
            return base
                .buildUpon()
                .setAvailableCommands(buildAvailablePlayerCommands(base.availableCommands))
                .apply {
                    if (
                        mergedMeta != null &&
                            base.currentMediaItemIndex in 0 until base.playlist.size
                    ) {
                        val updatedPlaylist = base.playlist.toMutableList()
                        val current = updatedPlaylist[base.currentMediaItemIndex]
                        updatedPlaylist[base.currentMediaItemIndex] =
                            current.buildUpon().setMediaMetadata(mergedMeta).build()
                        setPlaylist(updatedPlaylist)
                    }
                }
                .build()
        }

        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
            if (playWhenReady) {
                playlist.emitEvent(TrackPlayerEvent.RemotePlay)
                playlist.play()
            } else {
                playlist.emitEvent(TrackPlayerEvent.RemotePause)
                playlist.pause()
            }
            return Futures.immediateVoidFuture()
        }

        override fun handleStop(): ListenableFuture<*> {
            playlist.emitEvent(TrackPlayerEvent.RemoteStop)
            playlist.stop()
            return Futures.immediateVoidFuture()
        }

        override fun handleSeek(
            mediaItemIndex: Int,
            positionMs: Long,
            seekCommand: Int,
        ): ListenableFuture<*> {
            when (seekCommand) {
                Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                Player.COMMAND_SEEK_TO_NEXT -> {
                    playlist.emitEvent(TrackPlayerEvent.RemoteNext)
                    playlist.next()
                }
                Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                Player.COMMAND_SEEK_TO_PREVIOUS -> {
                    playlist.emitEvent(TrackPlayerEvent.RemotePrevious)
                    playlist.previous()
                }
                Player.COMMAND_SEEK_FORWARD -> {
                    val intervalSec = currentOptions?.forwardInterval ?: 10.0
                    playlist.emitEvent(TrackPlayerEvent.RemoteForward(intervalSec))
                    playlist.seekForward(intervalSec)
                }
                Player.COMMAND_SEEK_BACK -> {
                    val intervalSec = currentOptions?.backwardInterval ?: 10.0
                    playlist.emitEvent(TrackPlayerEvent.RemoteBackward(intervalSec))
                    playlist.seekBackward(intervalSec)
                }
                else -> {
                    if (
                        seekCommand == Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM &&
                            positionMs >= 0L &&
                            positionMs != C.TIME_UNSET
                    ) {
                        playlist.emitEvent(TrackPlayerEvent.RemoteSeek(positionMs / 1000.0))
                    }
                    return super.handleSeek(mediaItemIndex, positionMs, seekCommand)
                }
            }
            return Futures.immediateVoidFuture()
        }
    }

    private fun ensureSession(playlist: AudioPlaylist) {
        if (mediaSession != null && currentPlayable === playlist) {
            syncSessionStateAndControllers()
            return
        }
        removePlayerListener()
        mediaSession?.let {
            removeSession(it)
            it.release()
        }
        val wrapped = TrackSessionPlayer(playlist)
        val sessionBuilder =
            MediaLibrarySession.Builder(this, wrapped, AudioMediaSessionCallback(this))
                .setId("ExpoTrackPlayerSession")
        packageManager.getLaunchIntentForPackage(packageName)?.let { launchIntent ->
            val activityIntent =
                PendingIntent.getActivity(
                    this,
                    0,
                    launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
            sessionBuilder.setSessionActivity(activityIntent)
        }
        val session = sessionBuilder.build()
        addSession(session)
        mediaSession = session
        sessionPlayer = wrapped
        updateSessionLayout()
        addPlayerListener(playlist)
    }

    internal fun setPlayableOptions(
        playlist: AudioPlaylist,
        metadata: Metadata?,
        options: RemoteControlConfig?,
    ) {
        runOnMain {
            val isSwitch = playlist !== currentPlayable
            if (isSwitch) {
                currentPlayable?.isActiveForLockScreen = false
            }
            currentPlayable = playlist
            currentMetadata = metadata
            currentOptions = options
            playlist.isActiveForLockScreen = true
            ensureSession(playlist)
        }
    }

    internal fun setPlayableMetadata(playlist: AudioPlaylist, metadata: Metadata?) {
        runOnMain {
            if (playlist !== currentPlayable) return@runOnMain
            if (
                currentMetadata?.hasSameContent(metadata) == true ||
                    (currentMetadata == null && metadata == null)
            ) {
                return@runOnMain
            }
            currentMetadata = metadata
            sessionPlayer?.refreshState()
            updateSessionLayout()
        }
    }

    fun unregisterPlayable() {
        runOnMain {
            currentPlayable?.isActiveForLockScreen = false
            removePlayerListener()
            currentMetadata = null
            mediaSession?.let {
                removeSession(it)
                it.release()
            }
            mediaSession = null
            sessionPlayer = null
            currentPlayable = null
            currentOptions = null
            stopForeground(STOP_FOREGROUND_REMOVE)
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? =
        mediaSession

    override fun onBind(intent: Intent?): IBinder? =
        if (intent?.action == AudioPlaybackServiceConnection.ACTION_LOCAL_BIND) {
            binder
        } else {
            super.onBind(intent)
        }

    fun supportsNextTrack() = currentPlayable?.supportsNextTrack == true

    fun supportsPreviousTrack() = currentPlayable?.supportsPreviousTrack == true

    fun supportsCapability(capability: RemoteCommandType) = hasCapability(capability)

    fun prepareBrowseItems(mediaId: String): Pair<List<MediaItem>, Int>? {
        val (tracks, startIndex) = BrowseTreeRepository.findPlayableSiblings(mediaId) ?: return null
        val playlist = currentPlayable ?: return null
        val items = playlist.createMediaItems(tracks)
        if (items.isEmpty()) return null
        val validSources = items.mapNotNull { it.localConfiguration?.tag as? AudioSource }
        val safeStart = startIndex.coerceIn(0, validSources.lastIndex)
        runOnMain { playlist.adoptBrowseQueue(validSources, safeStart) }
        return items to safeStart
    }

    override fun onDestroy() {
        BrowseTreeRepository.removeChangeListener(browseTreeListener)
        removePlayerListener()
        mediaSession?.let {
            removeSession(it)
            it.release()
        }
        mediaSession = null
        sessionPlayer = null
        currentPlayable = null
        currentMetadata = null
        currentOptions = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun addPlayerListener(playlist: AudioPlaylist) {
        val listener =
            object : Player.Listener {
                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    updateSessionLayout()
                }

                override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                    updateSessionLayout()
                }

                override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                    syncSessionStateAndControllers()
                }

                override fun onTimelineChanged(
                    timeline: androidx.media3.common.Timeline,
                    reason: Int,
                ) {
                    syncSessionStateAndControllers()
                }

                override fun onRepeatModeChanged(repeatMode: Int) {
                    syncSessionStateAndControllers()
                }
            }
        playbackListener = listener
        playlist.player.addListener(listener)
    }

    private fun removePlayerListener() {
        val playlist = currentPlayable
        val listener = playbackListener ?: return
        playbackListener = null
        runOnMain { playlist?.player?.removeListener(listener) }
    }

    companion object {
        const val CHANNEL_ID = "expo_track_player_channel"
        private const val NOTIFICATION_ID = 1001
        const val ACTION_TOGGLE_FAVORITE = "expo.modules.trackplayer.TOGGLE_FAVORITE"
        val TOGGLE_FAVORITE_COMMAND = SessionCommand(ACTION_TOGGLE_FAVORITE, Bundle.EMPTY)
    }
}
