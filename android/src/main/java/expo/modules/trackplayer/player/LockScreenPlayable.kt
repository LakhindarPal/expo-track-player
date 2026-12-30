package expo.modules.trackplayer.player

import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import expo.modules.kotlin.AppContext
import expo.modules.trackplayer.models.Metadata
import expo.modules.trackplayer.models.RemoteControlConfig
import expo.modules.trackplayer.models.RemotePlayerEvent
import expo.modules.trackplayer.service.AudioPlaybackServiceConnection
import expo.modules.trackplayer.service.ServiceBindingState

@OptIn(UnstableApi::class)
internal interface LockScreenPlayable {
    val player: Player
    val appContext: AppContext?
    var isActiveForLockScreen: Boolean
    var metadata: Metadata?
    var remoteControlConfig: RemoteControlConfig?
    var mediaSession: MediaSession
    val serviceConnection: AudioPlaybackServiceConnection

    val isLive: Boolean
        get() = player.isCurrentMediaItemLive

    val supportsNextTrack: Boolean
        get() = false

    val supportsPreviousTrack: Boolean
        get() = false

    fun assignBasicMediaSession()

    fun stop() = player.stop()

    fun nextTrack() = Unit

    fun previousTrack() = Unit

    fun emitRemoteEvent(event: RemotePlayerEvent) = Unit

    fun setActiveForLockScreen(
        active: Boolean,
        metadata: Metadata? = null,
        options: RemoteControlConfig? = null,
    ) {
        if (active) {
            this.metadata = metadata
            this.remoteControlConfig = options
            this.isActiveForLockScreen = true

            if (serviceConnection.bindingState == ServiceBindingState.UNBOUND) {
                serviceConnection.bindWithService()
            }

            val binder = serviceConnection.playbackServiceBinder
            if (binder != null && serviceConnection.bindingState == ServiceBindingState.BOUND) {
                binder.service.setPlayableOptions(this, metadata, options)
            } else if (serviceConnection.bindingState != ServiceBindingState.BINDING) {
                appContext
                    ?.jsLogger
                    ?.error(
                        "[expo-track-player] Failed to activate lock screen controls - service binding failed"
                    )
            }
        } else if (isActiveForLockScreen) {
            this.isActiveForLockScreen = false
            serviceConnection.playbackServiceBinder?.service?.unregisterPlayable()
        }
    }

    fun updateLockScreenMetadata(metadata: Metadata) {
        this.metadata = metadata
        if (!isActiveForLockScreen) return
        val binder = serviceConnection.playbackServiceBinder
        if (binder != null && serviceConnection.bindingState == ServiceBindingState.BOUND) {
            binder.service.setPlayableMetadata(this, metadata)
        } else {
            appContext
                ?.jsLogger
                ?.warn(
                    "[expo-track-player] Cannot update lock screen metadata - service not connected"
                )
        }
    }
}
