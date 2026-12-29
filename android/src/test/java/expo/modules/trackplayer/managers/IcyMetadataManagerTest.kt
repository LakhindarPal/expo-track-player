package expo.modules.trackplayer.managers

import expo.modules.trackplayer.models.IcyMetadataRecord
import expo.modules.trackplayer.models.Metadata
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class IcyMetadataManagerTest {

    @Test
    fun deduplicatesByRawAndFallbackSignature_andResetsCleanly() {
        val received = mutableListOf<Pair<IcyMetadataRecord, Metadata?>>()
        val manager =
            IcyMetadataManager().apply {
                updateMetadataFromIcy = false
                setListener { record, merged -> received.add(record to merged) }
            }

        val rawRecord = IcyMetadataRecord(title = "Song", artist = "Artist", raw = "Artist - Song")
        manager.onMetadataReceived(rawRecord, null)
        manager.onMetadataReceived(rawRecord, null)
        assertEquals(1, received.size)
        assertNull(received[0].second)

        // Fallback signature when raw is null
        val fallbackRecord =
            IcyMetadataRecord(title = "Live", artist = "DJ", album = "Set", url = "https://x.io")
        manager.onMetadataReceived(fallbackRecord, null)
        manager.onMetadataReceived(fallbackRecord, null)
        assertEquals(2, received.size)

        // reset() allows re-emitting the same signature
        manager.reset()
        manager.onMetadataReceived(fallbackRecord, null)
        assertEquals(3, received.size)
    }

    @Test
    fun mergesIntoCurrentMetadata_whenUpdateMetadataFromIcyEnabled() {
        var lastMerged: Metadata? = null
        val manager =
            IcyMetadataManager().apply {
                updateMetadataFromIcy = true
                setListener { _, merged -> lastMerged = merged }
            }

        val base =
            Metadata(
                title = "Station",
                artist = "Default Artist",
                album = "Radio",
                artwork = "https://example.com/default.jpg",
            )
        val record =
            IcyMetadataRecord(
                title = "New Track",
                artist = null,
                artwork = "https://example.com/track.jpg",
                raw = "New Track",
            )

        manager.onMetadataReceived(record, base)
        assertEquals("New Track", lastMerged?.title)
        assertEquals("Default Artist", lastMerged?.artist)
        assertEquals("Radio", lastMerged?.album)
        assertEquals("https://example.com/track.jpg", lastMerged?.artwork)
    }
}
