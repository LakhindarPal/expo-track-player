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
        assertEquals(rawRecord, received[0].first)
        assertNull(received[0].second)

        // Fallback signature when raw is null
        val fallbackRecord =
            IcyMetadataRecord(title = "Live", artist = "DJ", album = "Set", url = "https://x.io")
        manager.onMetadataReceived(fallbackRecord, null)
        manager.onMetadataReceived(fallbackRecord, null)
        assertEquals(2, received.size)
        assertEquals(fallbackRecord, received[1].first)

        // reset() allows re-emitting the same signature
        manager.reset()
        manager.onMetadataReceived(fallbackRecord, null)
        assertEquals(3, received.size)
        assertEquals(fallbackRecord, received[2].first)
    }

    @Test
    fun mergesIntoCurrentMetadata_whenUpdateMetadataFromIcyEnabled_includingNullBaseAndEmptyString() {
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
                isFavorite = true,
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
        assertEquals(true, lastMerged?.isFavorite)

        // Null currentMetadata populates directly from ICY record
        manager.reset()
        manager.onMetadataReceived(IcyMetadataRecord(title = "Solo", artist = "DJ"), null)
        assertEquals("Solo", lastMerged?.title)
        assertEquals("DJ", lastMerged?.artist)
        assertNull(lastMerged?.album)
    }

    @Test
    fun deduplicationFallbackChecksEveryField() {
        val received = mutableListOf<IcyMetadataRecord>()
        val manager =
            IcyMetadataManager().apply {
                setListener { record, _ -> received.add(record) }
            }

        val variants =
            listOf(
                IcyMetadataRecord(
                    title = "Show",
                    artist = "A",
                    album = "Al",
                    url = "u",
                    artwork = "a.jpg",
                ),
                IcyMetadataRecord(
                    title = "Show 2",
                    artist = "A",
                    album = "Al",
                    url = "u",
                    artwork = "a.jpg",
                ),
                IcyMetadataRecord(
                    title = "Show 2",
                    artist = "B",
                    album = "Al",
                    url = "u",
                    artwork = "a.jpg",
                ),
                IcyMetadataRecord(
                    title = "Show 2",
                    artist = "B",
                    album = "Al 2",
                    url = "u",
                    artwork = "a.jpg",
                ),
                IcyMetadataRecord(
                    title = "Show 2",
                    artist = "B",
                    album = "Al 2",
                    url = "u2",
                    artwork = "a.jpg",
                ),
                IcyMetadataRecord(
                    title = "Show 2",
                    artist = "B",
                    album = "Al 2",
                    url = "u2",
                    artwork = "b.jpg",
                ),
            )
        variants.forEach { manager.onMetadataReceived(it, null) }
        assertEquals(variants, received)
    }
}
