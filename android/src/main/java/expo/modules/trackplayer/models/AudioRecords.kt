package expo.modules.trackplayer.models

import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.types.Enumerable
import expo.modules.kotlin.types.OptimizedRecord

@OptimizedRecord
class AudioSource(
    @Field val id: String? = null,
    @Field val uri: String? = null,
    @Field val headers: Map<String, String>? = null,
    @Field val title: String? = null,
    @Field val artist: String? = null,
    @Field val album: String? = null,
    @Field val artwork: String? = null,
    @Field val duration: Double? = null,
    @Field val isLive: Boolean? = null,
    @Field val isFavorite: Boolean? = null,
    @Field val mimeType: String? = null,
    @Field val expiresAt: Double? = null,
    @Field val extras: Map<String, Any?>? = null,
) : Record {
    fun toEventMap(): Map<String, Any?> = buildMap {
        id?.let { put("id", it) }
        uri?.let { put("uri", it) }
        headers?.let { put("headers", it) }
        title?.let { put("title", it) }
        artist?.let { put("artist", it) }
        album?.let { put("album", it) }
        artwork?.let { put("artwork", it) }
        duration?.let { put("duration", it) }
        isLive?.let { put("isLive", it) }
        isFavorite?.let { put("isFavorite", it) }
        mimeType?.let { put("mimeType", it) }
        expiresAt?.let { put("expiresAt", it) }
        extras?.let { put("extras", it) }
    }
}

@OptimizedRecord
class TrackSourcePatch(
    @Field val uri: String? = null,
    @Field val headers: Map<String, String>? = null,
    @Field val mimeType: String? = null,
    @Field val expiresAt: Double? = null,
) : Record

enum class LoopMode(val value: String) : Enumerable {
    NONE("none"),
    TRACK("track"),
    QUEUE("queue"),
    AUTOPLAY("autoplay"),
}

@OptimizedRecord
class Metadata(
    @Field val title: String? = null,
    @Field val artist: String? = null,
    @Field val album: String? = null,
    @Field val artwork: String? = null,
    @Field val isFavorite: Boolean? = null,
) : Record {
    fun hasSameContent(other: Metadata?): Boolean =
        other != null &&
            title == other.title &&
            artist == other.artist &&
            album == other.album &&
            artwork == other.artwork &&
            isFavorite == other.isFavorite

    fun toEventMap(): Map<String, Any?> = buildMap {
        title?.let { put("title", it) }
        artist?.let { put("artist", it) }
        album?.let { put("album", it) }
        artwork?.let { put("artwork", it) }
        isFavorite?.let { put("isFavorite", it) }
    }
}

@OptimizedRecord
class RemoteControlConfig(
    @Field val capabilities: List<RemoteCommandType>? = null,
    @Field val forwardInterval: Double? = null,
    @Field val backwardInterval: Double? = null,
    @Field val isLiveStream: Boolean? = null,
) : Record

@OptimizedRecord
class SetupOptions(
    @Field val contentType: AudioContentType = AudioContentType.MUSIC,
    @Field val pauseOnDisconnect: Boolean = true,
    @Field val audioMixing: AudioMixingMode = AudioMixingMode.EXCLUSIVE,
    @Field val updateMetadataFromIcy: Boolean = false,
) : Record

@OptimizedRecord
class SetQueueOptions(
    @Field val startIndex: Int? = null,
    @Field val startPlaying: Boolean = false,
) : Record

@OptimizedRecord
class IcyMetadataRecord(
    @Field val title: String? = null,
    @Field val artist: String? = null,
    @Field val album: String? = null,
    @Field val artwork: String? = null,
    @Field val url: String? = null,
    @Field val raw: String? = null,
) : Record {
    fun toEventMap(): Map<String, Any?> = buildMap {
        title?.let { put("title", it) }
        artist?.let { put("artist", it) }
        album?.let { put("album", it) }
        artwork?.let { put("artwork", it) }
        url?.let { put("url", it) }
        raw?.let { put("raw", it) }
    }
}

@OptimizedRecord
class BrowseNodeRecord(
    @Field val id: String = "",
    @Field val title: String = "",
    @Field val subtitle: String? = null,
    @Field val artwork: String? = null,
    @Field val track: AudioSource? = null,
    @Field val children: List<BrowseNodeRecord>? = null,
) : Record
