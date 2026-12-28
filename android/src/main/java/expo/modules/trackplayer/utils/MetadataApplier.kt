package expo.modules.trackplayer.utils

import expo.modules.trackplayer.models.IcyMetadataRecord
import expo.modules.trackplayer.models.Metadata

internal object MetadataApplier {
    fun merge(base: Metadata?, record: IcyMetadataRecord): Metadata =
        Metadata(
            title = record.title ?: base?.title,
            artist = record.artist ?: base?.artist,
            album = record.album ?: base?.album,
            artwork = record.artwork ?: base?.artwork,
        )
}
