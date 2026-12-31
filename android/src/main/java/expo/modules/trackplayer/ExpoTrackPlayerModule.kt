package expo.modules.trackplayer

import android.os.Handler
import android.os.Looper
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.trackplayer.managers.BrowseTreeRepository
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.BrowseNodeRecord
import expo.modules.trackplayer.models.LoopMode
import expo.modules.trackplayer.models.Metadata
import expo.modules.trackplayer.models.RemoteControlConfig
import expo.modules.trackplayer.models.SetQueueOptions
import expo.modules.trackplayer.models.SetupOptions
import expo.modules.trackplayer.models.TrackPlayerEvent
import expo.modules.trackplayer.models.TrackSourcePatch
import expo.modules.trackplayer.player.AudioPlaylist

@androidx.annotation.OptIn(UnstableApi::class)
class ExpoTrackPlayerModule : Module() {
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile private var isDestroyed = false
    private var singletonPlaylist: AudioPlaylist? = null

    override fun definition() = ModuleDefinition {
        Name("ExpoTrackPlayer")

        Events(*TrackPlayerEvent.ALL_EVENT_NAMES)

        OnCreate { isDestroyed = false }

        OnDestroy {
            isDestroyed = true
            val playlist = singletonPlaylist
            singletonPlaylist = null
            BrowseTreeRepository.clear()
            if (playlist != null) {
                runOnMain { playlist.destroy() }
            }
        }

        AsyncFunction("setup") { options: SetupOptions?, promise: Promise ->
            runOnMain {
                if (isDestroyed) {
                    promise.reject(
                        "ERR_DESTROYED",
                        "ExpoTrackPlayer module has been destroyed",
                        null,
                    )
                    return@runOnMain
                }
                val ctx =
                    appContext.reactContext
                        ?: run {
                            promise.reject(
                                "ERR_CONTEXT_LOST",
                                "React context is unavailable",
                                null,
                            )
                            return@runOnMain
                        }
                try {
                    if (singletonPlaylist == null) {
                        val appCtx = ctx.applicationContext
                        val httpFactory = DefaultHttpDataSource.Factory()
                        val dataSourceFactory = DefaultDataSource.Factory(appCtx, httpFactory)

                        singletonPlaylist =
                            AudioPlaylist(
                                context = appCtx,
                                appContext = appContext,
                                dataSourceFactory = dataSourceFactory,
                                updateIntervalMs = 500L,
                                options = options,
                                emitEvent = { event ->
                                    this@ExpoTrackPlayerModule.sendEvent(
                                        event.eventName,
                                        event.toPayload(),
                                    )
                                },
                            )
                    }
                    promise.resolve(null)
                } catch (t: Throwable) {
                    promise.reject("ERR_SETUP", t.message, t)
                }
            }
        }

        Function("play") { runOnMain { singletonPlaylist?.play() } }
        Function("pause") { runOnMain { singletonPlaylist?.pause() } }
        Function("stop") { runOnMain { singletonPlaylist?.stop() } }
        Function("next") { runOnMain { singletonPlaylist?.next() } }
        Function("previous") { runOnMain { singletonPlaylist?.previous() } }

        Function("skipTo") { index: Int ->
            if (index < 0) return@Function
            runOnMain { singletonPlaylist?.skipTo(index) }
        }

        Function("seekTo") { seconds: Double ->
            val validSeconds = if (!seconds.isFinite()) 0.0 else maxOf(0.0, seconds)
            runOnMain { singletonPlaylist?.seekTo(validSeconds) }
        }

        Function("addTrack") { source: AudioSource ->
            runOnMain { singletonPlaylist?.addTracks(listOf(source)) }
        }

        Function("addTracks") { sources: List<AudioSource> ->
            runOnMain { singletonPlaylist?.addTracks(sources) }
        }

        Function("insertTrack") { index: Int, source: AudioSource ->
            runOnMain { singletonPlaylist?.insertTracks(maxOf(0, index), listOf(source)) }
        }

        Function("insertTracks") { index: Int, sources: List<AudioSource> ->
            runOnMain { singletonPlaylist?.insertTracks(maxOf(0, index), sources) }
        }

        Function("removeTrack") { index: Int ->
            if (index < 0) return@Function
            runOnMain { singletonPlaylist?.removeTracks(index, index + 1) }
        }

        Function("removeTracks") { fromIndex: Int, toIndex: Int ->
            if (fromIndex < 0 || toIndex < fromIndex) return@Function
            runOnMain { singletonPlaylist?.removeTracks(fromIndex, toIndex) }
        }

        Function("replaceTrack") { index: Int, source: AudioSource ->
            if (index < 0) return@Function
            runOnMain { singletonPlaylist?.replaceTracks(index, index + 1, listOf(source)) }
        }

        Function("replaceTracks") { fromIndex: Int, toIndex: Int, sources: List<AudioSource> ->
            if (fromIndex < 0 || toIndex < fromIndex) return@Function
            runOnMain { singletonPlaylist?.replaceTracks(fromIndex, toIndex, sources) }
        }

        Function("moveTrack") { fromIndex: Int, toIndex: Int ->
            if (fromIndex < 0 || toIndex < 0 || fromIndex == toIndex) return@Function
            runOnMain { singletonPlaylist?.moveTrack(fromIndex, toIndex) }
        }

        Function("reshuffle") { order: List<Int>? ->
            runOnMain { singletonPlaylist?.reshuffle(order) }
        }

        Function("setQueue") { sources: List<AudioSource>, options: SetQueueOptions? ->
            runOnMain { singletonPlaylist?.setQueue(sources, options) }
        }

        Function("clearQueue") {
            runOnMain { singletonPlaylist?.clear() }
        }

        Function("setVolume") { volume: Float ->
            if (!volume.isFinite()) return@Function
            runOnMain { singletonPlaylist?.setVolume(volume.coerceIn(0f, 1f)) }
        }

        Function("setPlaybackSpeed") { rate: Float ->
            if (!rate.isFinite()) return@Function
            runOnMain { singletonPlaylist?.setPlaybackRate(rate.coerceIn(0.1f, 2.0f)) }
        }

        Function("setRepeatMode") { mode: LoopMode ->
            runOnMain { singletonPlaylist?.loopMode = mode }
        }

        Function("setShuffleMode") { enabled: Boolean ->
            runOnMain { singletonPlaylist?.setShuffleMode(enabled) }
        }

        Function("setRemoteControls") { options: RemoteControlConfig ->
            runOnMain {
                singletonPlaylist?.setActiveForLockScreen(
                    singletonPlaylist?.metadata,
                    options,
                )
            }
        }

        Function("updateMetadata") { metadata: Metadata ->
            runOnMain {
                val playlist = singletonPlaylist ?: return@runOnMain
                if (playlist.currentTrackIndex < 0) return@runOnMain
                val merged =
                    Metadata(
                        title = metadata.title ?: playlist.metadata?.title,
                        artist = metadata.artist ?: playlist.metadata?.artist,
                        album = metadata.album ?: playlist.metadata?.album,
                        artwork = metadata.artwork ?: playlist.metadata?.artwork,
                        isFavorite = metadata.isFavorite ?: playlist.metadata?.isFavorite,
                    )
                playlist.updateLockScreenMetadata(merged)
                val event = TrackPlayerEvent.MetadataChanged(merged)
                sendEvent(event.eventName, event.toPayload())
            }
        }

        Function("setBrowseTree") { tree: List<BrowseNodeRecord> ->
            runOnMain { BrowseTreeRepository.setTree(tree) }
        }

        Function("setSleepTimer") { duration: Double ->
            runOnMain { singletonPlaylist?.setSleepTimer(duration) }
        }

        Function("setSleepTimerTracks") { count: Int ->
            runOnMain { singletonPlaylist?.setSleepTimerTracks(count) }
        }

        Function("clearSleepTimer") {
            runOnMain { singletonPlaylist?.clearSleepTimer() }
        }

        Function("setAutoplayTrack") { requestId: String, source: AudioSource? ->
            runOnMain { singletonPlaylist?.setAutoplayTrack(requestId, source) }
        }

        Function("setTrackSourceListenerEnabled") { enabled: Boolean ->
            runOnMain { singletonPlaylist?.setTrackSourceListenerEnabled(enabled) }
        }

        Function("resolveTrackSource") { requestId: String, patch: TrackSourcePatch? ->
            runOnMain { singletonPlaylist?.resolveTrackSource(requestId, patch) }
        }
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            mainHandler.post(block)
        }
    }
}
