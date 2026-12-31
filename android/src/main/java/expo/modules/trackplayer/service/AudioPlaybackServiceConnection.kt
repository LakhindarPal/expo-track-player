package expo.modules.trackplayer.service

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Binder
import android.os.IBinder
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import expo.modules.kotlin.AppContext
import expo.modules.trackplayer.player.AudioPlaylist
import java.lang.ref.WeakReference

internal enum class ServiceBindingState {
    UNBOUND,
    BINDING,
    BOUND,
    FAILED,
}

@OptIn(UnstableApi::class)
internal class AudioPlaybackServiceBinder(val service: TrackPlayerService) : Binder()

@OptIn(UnstableApi::class)
internal class AudioPlaybackServiceConnection(
    private val playlistRef: WeakReference<AudioPlaylist>,
    appContext: AppContext,
    context: Context,
) : ServiceConnection {
    private val appContextRef = WeakReference(appContext)
    private val appCtx: Context = context.applicationContext ?: context

    @Volatile
    var bindingState: ServiceBindingState = ServiceBindingState.UNBOUND
        private set

    var playbackServiceBinder: AudioPlaybackServiceBinder? = null
        private set

    private var released = false

    fun bindWithService() {
        if (
            released ||
                bindingState == ServiceBindingState.BINDING ||
                bindingState == ServiceBindingState.BOUND
        ) {
            return
        }
        bindingState = ServiceBindingState.BINDING
        val intent = Intent(appCtx, TrackPlayerService::class.java).setAction(ACTION_LOCAL_BIND)
        try {
            if (!appCtx.bindService(intent, this, Context.BIND_AUTO_CREATE)) {
                bindingState = ServiceBindingState.FAILED
            }
        } catch (e: Exception) {
            bindingState = ServiceBindingState.FAILED
            appContextRef
                .get()
                ?.jsLogger
                ?.error("[expo-track-player] Failed to bind TrackPlayerService", e)
        }
    }

    override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
        if (released) {
            unbind()
            return
        }
        val binder = service as? AudioPlaybackServiceBinder ?: return
        playbackServiceBinder = binder
        bindingState = ServiceBindingState.BOUND

        val playlist = playlistRef.get()
        if (playlist != null && playlist.isActiveForLockScreen) {
            binder.service.setPlayableOptions(
                playlist,
                playlist.metadata,
                playlist.remoteControlConfig,
            )
        }
    }

    override fun onServiceDisconnected(name: ComponentName?) {
        playlistRef.get()?.isActiveForLockScreen = false
        playbackServiceBinder = null
        bindingState = ServiceBindingState.UNBOUND
    }

    override fun onBindingDied(name: ComponentName?) = handleBindingFailure()

    override fun onNullBinding(name: ComponentName?) = handleBindingFailure()

    private fun handleBindingFailure() {
        try {
            appCtx.unbindService(this)
        } catch (_: IllegalArgumentException) {}
        playlistRef.get()?.isActiveForLockScreen = false
        playbackServiceBinder = null
        bindingState = ServiceBindingState.FAILED
    }

    fun unbind() {
        if (
            bindingState == ServiceBindingState.BOUND || bindingState == ServiceBindingState.BINDING
        ) {
            try {
                appCtx.unbindService(this)
            } catch (_: IllegalArgumentException) {}
        }
        playbackServiceBinder = null
        bindingState = ServiceBindingState.UNBOUND
    }

    fun release() {
        released = true
        unbind()
    }

    companion object {
        const val ACTION_LOCAL_BIND = "expo.modules.trackplayer.action.LOCAL_BIND"
    }
}
