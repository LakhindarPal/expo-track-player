package expo.modules.trackplayer.service

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Binder
import android.os.Build
import android.os.IBinder
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import expo.modules.kotlin.AppContext
import expo.modules.trackplayer.player.LockScreenPlayable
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
    private val playableRef: WeakReference<LockScreenPlayable>,
    appContext: AppContext,
) : ServiceConnection {
    private val appContextRef = WeakReference(appContext)
    private val context: Context?
        get() = appContextRef.get()?.reactContext

    @Volatile
    var bindingState: ServiceBindingState = ServiceBindingState.UNBOUND
        private set

    var playbackServiceBinder: AudioPlaybackServiceBinder? = null
        private set

    private var released = false

    fun bindWithService() {
        val ctx =
            context
                ?: run {
                    bindingState = ServiceBindingState.FAILED
                    return
                }
        if (
            released ||
                bindingState == ServiceBindingState.BINDING ||
                bindingState == ServiceBindingState.BOUND
        ) {
            return
        }
        bindingState = ServiceBindingState.BINDING
        val intent = Intent(ctx, TrackPlayerService::class.java)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent)
            } else {
                ctx.startService(intent)
            }
            val flags =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    Context.BIND_AUTO_CREATE or Context.BIND_INCLUDE_CAPABILITIES
                } else {
                    Context.BIND_AUTO_CREATE
                }
            if (!ctx.bindService(intent, this, flags)) {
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
        binder.service.appContext = appContextRef.get()

        val playable = playableRef.get()
        if (playable != null && playable.isActiveForLockScreen) {
            binder.service.setPlayableOptions(
                playable,
                playable.metadata,
                playable.remoteControlConfig,
            )
        }
    }

    override fun onServiceDisconnected(name: ComponentName?) {
        playbackServiceBinder = null
        bindingState = ServiceBindingState.UNBOUND
    }

    override fun onBindingDied(name: ComponentName?) {
        playbackServiceBinder = null
        bindingState = ServiceBindingState.FAILED
    }

    override fun onNullBinding(name: ComponentName?) {
        playbackServiceBinder = null
        bindingState = ServiceBindingState.FAILED
    }

    fun unbind() {
        val ctx = context
        if (
            ctx != null &&
                (bindingState == ServiceBindingState.BOUND ||
                    bindingState == ServiceBindingState.BINDING)
        ) {
            try {
                ctx.unbindService(this)
            } catch (_: IllegalArgumentException) {}
        }
        playbackServiceBinder = null
        bindingState = ServiceBindingState.UNBOUND
    }

    fun release() {
        released = true
        unbind()
    }
}
