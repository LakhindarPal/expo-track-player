package expo.modules.trackplayer.service

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import expo.modules.kotlin.AppContext
import expo.modules.trackplayer.managers.BrowseTreeRepository
import expo.modules.trackplayer.models.Metadata
import expo.modules.trackplayer.models.RemoteCommandType
import expo.modules.trackplayer.models.RemoteControlConfig
import expo.modules.trackplayer.models.SetQueueOptions
import expo.modules.trackplayer.models.TrackPlayerEvent
import expo.modules.trackplayer.player.AudioPlaylist
import expo.modules.trackplayer.player.LockScreenPlayable
import java.lang.ref.WeakReference
import kotlinx.coroutines.launch

@OptIn(UnstableApi::class)
class TrackPlayerService : MediaLibraryService() {
    private lateinit var audioManager: AudioManager
    private val binder = AudioPlaybackServiceBinder(this)
    internal var mediaSession: MediaLibrarySession? = null
    internal var sessionMetadataPlayer: MetadataInjectingPlayer? = null
    internal var currentMetadata: Metadata? = null
    internal var currentPlayable: LockScreenPlayable? = null
    internal var currentOptions: RemoteControlConfig? = null

    private var weakContext: WeakReference<AppContext>? = null
    internal var appContext: AppContext?
        get() = weakContext?.get()
        set(value) {
            weakContext = value?.let(::WeakReference)
        }

    var playsInSilentMode = true
    private var playbackListener: Player.Listener? = null

    private val browseTreeListener: () -> Unit = {
        mediaSession?.notifyChildrenChanged(BrowseTreeRepository.ROOT_ID, Int.MAX_VALUE, null)
    }

    override fun onCreate() {
        super.onCreate()
        audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this)
                .setChannelId(CHANNEL_ID)
                .setNotificationId(NOTIFICATION_ID)
                .build()
        )
        ensurePlaceholderForegroundNotification()
        BrowseTreeRepository.addChangeListener(browseTreeListener)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensurePlaceholderForegroundNotification()
        val currentPlayer = currentPlayable?.player
        val context = appContext
        if (currentPlayer == null || context == null) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf(startId)
            return START_NOT_STICKY
        }

        context.mainQueue.launch {
            when (intent?.action) {
                ACTION_PLAY ->
                    if (shouldPlayInSilentMode()) {
                        currentPlayable?.emitRemoteEvent(TrackPlayerEvent.RemotePlay)
                        currentPlayer.play()
                    }
                ACTION_PAUSE -> {
                    currentPlayable?.emitRemoteEvent(TrackPlayerEvent.RemotePause)
                    currentPlayer.pause()
                }
                ACTION_TOGGLE ->
                    if (currentPlayer.isPlaying) {
                        currentPlayable?.emitRemoteEvent(TrackPlayerEvent.RemotePause)
                        currentPlayer.pause()
                    } else if (shouldPlayInSilentMode()) {
                        currentPlayable?.emitRemoteEvent(TrackPlayerEvent.RemotePlay)
                        currentPlayer.play()
                    }
                ACTION_STOP -> stopPlayback()
                ACTION_SEEK_FORWARD -> seekForward()
                ACTION_SEEK_BACKWARD -> seekBackward()
                ACTION_NEXT_TRACK -> nextTrack()
                ACTION_PREVIOUS_TRACK -> previousTrack()
            }
        }

        return super.onStartCommand(intent, flags, startId)
    }

    // Satisfies Android 14+ foreground-start deadline before the MediaLibrarySession is attached.
    private fun ensurePlaceholderForegroundNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                manager.createNotificationChannel(
                    NotificationChannel(
                        CHANNEL_ID,
                        "Playback Controls",
                        NotificationManager.IMPORTANCE_LOW,
                    )
                )
            }
        }
        val notification =
            NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(androidx.media3.session.R.drawable.media3_icon_circular_play)
                .setContentTitle("\u200E")
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
                .setSilent(true)
                .setShowWhen(false)
                .build()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            appContext
                ?.jsLogger
                ?.error(
                    "[expo-track-player] Failed to promote TrackPlayerService to foreground",
                    e,
                )
        }
    }

    private fun shouldPlayInSilentMode() =
        playsInSilentMode || audioManager.ringerMode == AudioManager.RINGER_MODE_NORMAL

    private fun createCommandButton(
        icon: Int,
        label: String,
        action: String,
        slot: Int,
    ): CommandButton =
        CommandButton.Builder(icon)
            .setDisplayName(label)
            .setEnabled(true)
            .setSessionCommand(SessionCommand(action, Bundle.EMPTY))
            .setSlots(slot)
            .build()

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

    private fun updateSessionCustomLayout(isPlaying: Boolean) {
        val session = mediaSession ?: return
        val caps = currentOptions?.capabilities.orEmpty()
        val hasPrev = caps.contains(RemoteCommandType.PREVIOUS) && supportsPreviousTrack()
        val hasNext = caps.contains(RemoteCommandType.NEXT) && supportsNextTrack()
        val hasBack = caps.contains(RemoteCommandType.JUMP_BACKWARD)
        val hasForward = caps.contains(RemoteCommandType.JUMP_FORWARD)

        val buttons = buildList {
            if (hasBack) {
                add(
                    createCommandButton(
                        skipIcon(currentOptions?.backwardInterval ?: 10.0, false),
                        "Seek Backward",
                        ACTION_SEEK_BACKWARD,
                        CommandButton.SLOT_BACK,
                    )
                )
            } else if (hasPrev) {
                add(
                    createCommandButton(
                        CommandButton.ICON_PREVIOUS,
                        "Previous Track",
                        ACTION_PREVIOUS_TRACK,
                        CommandButton.SLOT_BACK,
                    )
                )
            }

            add(
                CommandButton.Builder(
                        if (isPlaying) CommandButton.ICON_PAUSE else CommandButton.ICON_PLAY
                    )
                    .setDisplayName(if (isPlaying) "Pause" else "Play")
                    .setEnabled(true)
                    .setPlayerCommand(Player.COMMAND_PLAY_PAUSE)
                    .setSlots(CommandButton.SLOT_CENTRAL)
                    .build()
            )

            if (hasForward) {
                add(
                    createCommandButton(
                        skipIcon(currentOptions?.forwardInterval ?: 10.0, true),
                        "Seek Forward",
                        ACTION_SEEK_FORWARD,
                        CommandButton.SLOT_FORWARD,
                    )
                )
            } else if (hasNext) {
                add(
                    createCommandButton(
                        CommandButton.ICON_NEXT,
                        "Next Track",
                        ACTION_NEXT_TRACK,
                        CommandButton.SLOT_FORWARD,
                    )
                )
            }

            if (hasBack && hasPrev) {
                add(
                    createCommandButton(
                        CommandButton.ICON_PREVIOUS,
                        "Previous Track",
                        ACTION_PREVIOUS_TRACK,
                        CommandButton.SLOT_OVERFLOW,
                    )
                )
            }
            if (hasForward && hasNext) {
                add(
                    createCommandButton(
                        CommandButton.ICON_NEXT,
                        "Next Track",
                        ACTION_NEXT_TRACK,
                        CommandButton.SLOT_OVERFLOW,
                    )
                )
            }
        }

        session.setMediaButtonPreferences(buttons)
    }

    private fun resolveSessionPlayer(
        playable: LockScreenPlayable,
        options: RemoteControlConfig?,
    ): Player {
        val isLive = options?.isLiveStream ?: playable.isLive
        return object : ForwardingPlayer(playable.player) {
            override fun play() {
                playable.emitRemoteEvent(TrackPlayerEvent.RemotePlay)
                super.play()
            }

            override fun pause() {
                playable.emitRemoteEvent(TrackPlayerEvent.RemotePause)
                super.pause()
            }

            override fun stop() {
                playable.emitRemoteEvent(TrackPlayerEvent.RemoteStop)
                playable.stop()
            }

            override fun seekToNextMediaItem() {
                playable.emitRemoteEvent(TrackPlayerEvent.RemoteNext)
                playable.nextTrack()
            }

            override fun seekToPreviousMediaItem() {
                playable.emitRemoteEvent(TrackPlayerEvent.RemotePrevious)
                playable.previousTrack()
            }

            override fun seekToNext() {
                playable.emitRemoteEvent(TrackPlayerEvent.RemoteNext)
                playable.nextTrack()
            }

            override fun seekToPrevious() {
                playable.emitRemoteEvent(TrackPlayerEvent.RemotePrevious)
                playable.previousTrack()
            }

            override fun seekTo(positionMs: Long) {
                playable.emitRemoteEvent(TrackPlayerEvent.RemoteSeek(positionMs / 1000.0))
                super.seekTo(positionMs)
            }

            override fun seekTo(mediaItemIndex: Int, positionMs: Long) {
                playable.emitRemoteEvent(TrackPlayerEvent.RemoteSeek(positionMs / 1000.0))
                super.seekTo(mediaItemIndex, positionMs)
            }

            override fun getAvailableCommands(): Player.Commands =
                if (isLive)
                    super.getAvailableCommands()
                        .buildUpon()
                        .remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
                        .build()
                else super.getAvailableCommands()
        }
    }

    private fun rebuildSession(
        playable: LockScreenPlayable,
        metadata: Metadata?,
        options: RemoteControlConfig?,
    ) {
        mediaSession?.let {
            removeSession(it)
            it.release()
        }
        mediaSession = null
        sessionMetadataPlayer = null

        appContext?.mainQueue?.launch {
            val context = appContext?.reactContext ?: return@launch
            val sessionPlayer =
                MetadataInjectingPlayer(resolveSessionPlayer(playable, options)).apply {
                    updateMetadata(metadata)
                }
            val sessionBuilder =
                MediaLibrarySession.Builder(
                        context,
                        sessionPlayer,
                        AudioMediaSessionCallback(this@TrackPlayerService),
                    )
                    .setId("ExpoTrackPlayerSession_${playable.player.hashCode()}")
            packageManager.getLaunchIntentForPackage(packageName)?.let { launchIntent ->
                val activityIntent =
                    PendingIntent.getActivity(
                        context,
                        0,
                        launchIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                    )
                sessionBuilder.setSessionActivity(activityIntent)
            }
            val session = sessionBuilder.build()

            playable.mediaSession.release()
            playable.mediaSession = session
            addSession(session)
            mediaSession = session
            sessionMetadataPlayer = sessionPlayer

            updateSessionCustomLayout(playable.player.isPlaying)
            removePlayerListener()
            addPlayerListener(playable)
        }
    }

    internal fun setPlayableOptions(
        playable: LockScreenPlayable,
        metadata: Metadata?,
        options: RemoteControlConfig?,
    ) {
        val isSwitch = playable != currentPlayable
        if (isSwitch) {
            removePlayerListener()
            currentPlayable?.isActiveForLockScreen = false
        }
        currentPlayable = playable
        currentMetadata = metadata
        currentOptions = options
        playable.isActiveForLockScreen = true
        rebuildSession(playable, metadata, options)
    }

    internal fun setPlayableMetadata(playable: LockScreenPlayable, metadata: Metadata?) {
        if (playable != currentPlayable || metadata == currentMetadata) return
        currentMetadata = metadata
        sessionMetadataPlayer?.updateMetadata(metadata)
    }

    fun unregisterPlayable() {
        val playable = currentPlayable
        playable?.isActiveForLockScreen = false
        removePlayerListener()
        currentMetadata = null
        mediaSession?.let {
            removeSession(it)
            it.release()
        }
        mediaSession = null
        sessionMetadataPlayer = null
        playable?.assignBasicMediaSession()
        currentPlayable = null
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? =
        mediaSession

    override fun onBind(intent: Intent?): IBinder {
        super.onBind(intent)
        return binder
    }

    fun stopPlayback() {
        currentPlayable?.let {
            it.emitRemoteEvent(TrackPlayerEvent.RemoteStop)
            it.stop()
        }
    }

    fun seekForward() {
        val playable = currentPlayable ?: return
        val intervalSec = currentOptions?.forwardInterval ?: 10.0
        playable.emitRemoteEvent(TrackPlayerEvent.RemoteForward(intervalSec))
        playable.player.seekTo(
            playable.player.currentPosition + (intervalSec * 1000.0).toLong().coerceAtLeast(100L)
        )
    }

    fun seekBackward() {
        val playable = currentPlayable ?: return
        val intervalSec = currentOptions?.backwardInterval ?: 10.0
        playable.emitRemoteEvent(TrackPlayerEvent.RemoteBackward(intervalSec))
        playable.player.seekTo(
            (playable.player.currentPosition - (intervalSec * 1000.0).toLong().coerceAtLeast(100L))
                .coerceAtLeast(0L)
        )
    }

    fun nextTrack() {
        currentPlayable
            ?.takeIf { it.supportsNextTrack }
            ?.let {
                it.emitRemoteEvent(TrackPlayerEvent.RemoteNext)
                it.nextTrack()
            }
    }

    fun previousTrack() {
        currentPlayable
            ?.takeIf { it.supportsPreviousTrack }
            ?.let {
                it.emitRemoteEvent(TrackPlayerEvent.RemotePrevious)
                it.previousTrack()
            }
    }

    fun supportsNextTrack() = currentPlayable?.supportsNextTrack == true

    fun supportsPreviousTrack() = currentPlayable?.supportsPreviousTrack == true

    fun supportsStop() = currentOptions?.capabilities?.contains(RemoteCommandType.STOP) == true

    fun playBrowseSiblings(mediaId: String): Boolean {
        val (tracks, startIndex) =
            BrowseTreeRepository.findPlayableSiblings(mediaId) ?: return false
        val playlist = currentPlayable as? AudioPlaylist ?: return false
        appContext?.mainQueue?.launch {
            playlist.setQueue(tracks, SetQueueOptions(startIndex = startIndex, startPlaying = true))
        }
        return true
    }

    override fun onDestroy() {
        BrowseTreeRepository.removeChangeListener(browseTreeListener)
        removePlayerListener()
        mediaSession?.let {
            removeSession(it)
            it.release()
        }
        mediaSession = null
        sessionMetadataPlayer = null
        currentPlayable = null
        currentMetadata = null
        currentOptions = null
        super.onDestroy()
    }

    private fun addPlayerListener(playable: LockScreenPlayable) {
        val listener =
            object : Player.Listener {
                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    updateSessionCustomLayout(isPlaying)
                }
            }
        playbackListener = listener
        playable.player.addListener(listener)
    }

    private fun removePlayerListener() {
        val playable = currentPlayable
        val listener = playbackListener ?: return
        playbackListener = null
        appContext?.mainQueue?.launch { playable?.player?.removeListener(listener) }
    }

    companion object {
        const val CHANNEL_ID = "expo_track_player_channel"
        // Matches DefaultMediaNotificationProvider default so Media3 replaces the placeholder
        // seamlessly.
        private const val NOTIFICATION_ID = 1001
        const val ACTION_PLAY = "expo.modules.trackplayer.action.PLAY"
        const val ACTION_PAUSE = "expo.modules.trackplayer.action.PAUSE"
        const val ACTION_TOGGLE = "expo.modules.trackplayer.action.TOGGLE"
        const val ACTION_STOP = "expo.modules.trackplayer.action.STOP"
        const val ACTION_SEEK_FORWARD = "expo.modules.trackplayer.action.SEEK_FORWARD"
        const val ACTION_SEEK_BACKWARD = "expo.modules.trackplayer.action.SEEK_BACKWARD"
        const val ACTION_NEXT_TRACK = "expo.modules.trackplayer.action.NEXT_TRACK"
        const val ACTION_PREVIOUS_TRACK = "expo.modules.trackplayer.action.PREVIOUS_TRACK"
    }
}
