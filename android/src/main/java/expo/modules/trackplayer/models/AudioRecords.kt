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
    @Field val mimeType: String? = null,
    @Field val expiresAt: Double? = null,
    @Field val extras: Map<String, Any?>? = null,
) : Record {
    fun toEventMap(): Map<String, Any?> =
        mapOf(
            "id" to id,
            "uri" to uri,
            "headers" to headers,
            "title" to title,
            "artist" to artist,
            "album" to album,
            "artwork" to artwork,
            "duration" to duration,
            "isLive" to isLive,
            "mimeType" to mimeType,
            "expiresAt" to expiresAt,
            "extras" to extras,
        )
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
) : Record {
    fun toEventMap(): Map<String, Any?> =
        mapOf(
            "title" to title,
            "artist" to artist,
            "album" to album,
            "artwork" to artwork,
        )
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
    fun toEventMap(): Map<String, Any?> =
        mapOf(
            "title" to title,
            "artist" to artist,
            "album" to album,
            "artwork" to artwork,
            "url" to url,
            "raw" to raw,
        )
}

@OptimizedRecord
class BrowseNodeRecord(
    @Field val id: String = "",
    @Field val title: String = "",
    @Field val subtitle: String? = null,
    @Field val artwork: String? = null,
    @Field val track: AudioSource? = null,
    @Field val extras: Map<String, Any?>? = null,
    @Field val children: List<BrowseNodeRecord>? = null,
) : Record
