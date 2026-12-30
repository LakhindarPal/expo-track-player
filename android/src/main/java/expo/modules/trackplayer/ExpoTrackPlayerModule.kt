package expo.modules.trackplayer

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.core.net.toUri
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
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
import expo.modules.trackplayer.models.TrackSourcePatch
import expo.modules.trackplayer.player.AudioPlaylist
import expo.modules.trackplayer.utils.ResourceUtils
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient

@androidx.annotation.OptIn(UnstableApi::class)
class ExpoTrackPlayerModule : Module() {
    private val context: Context
        get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

    private val httpClient = OkHttpClient()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var singletonPlaylist: AudioPlaylist? = null

    @OptIn(DelicateCoroutinesApi::class)
    override fun definition() = ModuleDefinition {
        Name("ExpoTrackPlayer")

        Events(
            "playbackProgress",
            "playbackStateChanged",
            "isPlayingChanged",
            "playbackError",
            "repeatModeChanged",
            "shuffleModeChanged",
            "volumeChanged",
            "playbackSpeedChanged",
            "playbackEnded",
            "queueChanged",
            "trackChanged",
            "metadataChanged",
            "icyMetadataReceived",
            "sleepTimerChanged",
            "sleepTimerComplete",
            "autoplayTrackRequested",
            "autoplayTrackChanged",
            "trackSourceRequested",
            "remotePlay",
            "remotePause",
            "remoteNext",
            "remotePrevious",
            "remoteSeek",
            "remoteForward",
            "remoteBackward",
            "remoteStop",
        )

        OnDestroy {
            val playlist = singletonPlaylist
            singletonPlaylist = null
            if (playlist != null) {
                // Use GlobalScope because appContext.mainQueue is cancelled during reload (SDK 58
                // pattern).
                GlobalScope.launch(Dispatchers.Main) {
                    playlist.destroy()
                }
            }
        }

        AsyncFunction("setup") { options: SetupOptions?, promise: Promise ->
            runOnMain {
                if (singletonPlaylist == null) {
                    val okHttpFactory = OkHttpDataSource.Factory(httpClient)
                    val dataSourceFactory = DefaultDataSource.Factory(context, okHttpFactory)

                    val playlist =
                        AudioPlaylist(
                            context = context,
                            appContext = appContext,
                            dataSourceFactory = dataSourceFactory,
                            updateInterval = 500.0,
                            options = options,
                            emitEvent = { event, payload ->
                                this@ExpoTrackPlayerModule.sendEvent(event, payload ?: emptyMap())
                            },
                        )

                    playlist.setMediaItemCreator { source ->
                        val uriString = source.uri.orEmpty()
                        if (uriString.isBlank()) {
                            return@setMediaItemCreator MediaItem.Builder()
                                .setUri(android.net.Uri.EMPTY)
                                .setMediaId(source.id ?: "pending")
                                .setTag(source)
                                .build()
                        }
                        val uri = uriString.toUri()
                        val baseUri =
                            if (ResourceUtils.isRawResource(uri)) {
                                val name = ResourceUtils.getResourceName(uri, uriString)
                                ResourceUtils.getRawResourceURI(context, name)
                            } else {
                                uri
                            }

                        val mediaMetadata =
                            MediaMetadata.Builder()
                                .setTitle(source.title)
                                .setArtist(source.artist)
                                .setAlbumTitle(source.album)
                                .setArtworkUri(source.artwork?.toUri())
                                .build()

                        MediaItem.Builder()
                            .setUri(baseUri)
                            .setMediaId(source.id ?: uriString)
                            .setMimeType(source.mimeType)
                            .setMediaMetadata(mediaMetadata)
                            .apply {
                                if (source.isLive == true) {
                                    setLiveConfiguration(
                                        MediaItem.LiveConfiguration.Builder().build()
                                    )
                                }
                            }
                            .setTag(source)
                            .build()
                    }

                    singletonPlaylist = playlist
                }
                promise.resolve(null)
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

        AsyncFunction("seekTo") { seconds: Double, promise: Promise ->
                val validSeconds =
                    if (seconds.isNaN() || seconds.isInfinite()) 0.0 else maxOf(0.0, seconds)
                singletonPlaylist?.seekTo(validSeconds)
                promise.resolve(null)
            }
            .runOnQueue(Queues.MAIN)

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
            runOnMain { singletonPlaylist?.setVolume(volume.coerceIn(0f, 1f)) }
        }

        Function("setPlaybackSpeed") { rate: Float ->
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
                    true,
                    singletonPlaylist?.metadata,
                    options,
                )
            }
        }

        Function("updateMetadata") { metadata: Metadata ->
            runOnMain {
                singletonPlaylist?.updateLockScreenMetadata(metadata)
                sendEvent(
                    "metadataChanged",
                    mapOf(
                        "metadata" to
                            mapOf(
                                "title" to metadata.title,
                                "artist" to metadata.artist,
                                "album" to metadata.album,
                                "artwork" to metadata.artwork,
                            )
                    ),
                )
            }
        }

        Function("setBrowseTree") { tree: List<BrowseNodeRecord> ->
            BrowseTreeRepository.setTree(tree)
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

    companion object {
        val TAG: String = ExpoTrackPlayerModule::class.java.simpleName
    }
}
