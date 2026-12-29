package expo.modules.trackplayer.managers

import expo.modules.trackplayer.models.IcyMetadataRecord
import expo.modules.trackplayer.models.Metadata
import expo.modules.trackplayer.utils.MetadataApplier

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
                ?: "${record.title.orEmpty()}|${record.artist.orEmpty()}|${record.album.orEmpty()}|${record.url.orEmpty()}"
        if (signature == lastSignature) {
            return
        }
        lastSignature = signature

        val merged =
            if (updateMetadataFromIcy) {
                MetadataApplier.merge(currentMetadata, record)
            } else {
                null
            }
        listener?.invoke(record, merged)
    }

    fun reset() {
        lastSignature = null
    }
}
