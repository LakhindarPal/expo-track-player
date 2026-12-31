package expo.modules.trackplayer.managers

import expo.modules.trackplayer.models.IcyMetadataRecord
import expo.modules.trackplayer.models.Metadata

internal class IcyMetadataManager {
    private var lastSignature: String? = null
    private var listener: ((IcyMetadataRecord, Metadata?) -> Unit)? = null
    var updateMetadataFromIcy: Boolean = false

    fun setListener(listener: ((IcyMetadataRecord, Metadata?) -> Unit)?) {
        this.listener = listener
    }

    fun onMetadataReceived(record: IcyMetadataRecord, currentMetadata: Metadata?) {
        val signature =
            record.raw
                ?: "${record.title.orEmpty()}|${record.artist.orEmpty()}|${record.album.orEmpty()}|${record.artwork.orEmpty()}|${record.url.orEmpty()}"
        if (signature == lastSignature) {
            return
        }
        lastSignature = signature

        val merged =
            if (updateMetadataFromIcy) {
                Metadata(
                    title = record.title ?: currentMetadata?.title,
                    artist = record.artist ?: currentMetadata?.artist,
                    album = record.album ?: currentMetadata?.album,
                    artwork = record.artwork ?: currentMetadata?.artwork,
                    isFavorite = currentMetadata?.isFavorite,
                )
            } else {
                null
            }
        listener?.invoke(record, merged)
    }

    fun reset() {
        lastSignature = null
    }
}
