package expo.modules.trackplayer.utils

import androidx.annotation.OptIn
import androidx.media3.common.Metadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.metadata.icy.IcyInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

@OptIn(UnstableApi::class)
class StreamMetadataExtractorTest {

    @Test
    fun parseStreamTitle_splitsArtistAndTitle() {
        val (title, artist) = StreamMetadataExtractor.parseStreamTitle("Daft Punk - One More Time")
        assertEquals("One More Time", title)
        assertEquals("Daft Punk", artist)
    }

    @Test
    fun parseStreamTitle_trimsWhitespaceAndHandlesMissingSeparator() {
        val (title, artist) = StreamMetadataExtractor.parseStreamTitle("  Live Radio Show  ")
        assertEquals("Live Radio Show", title)
        assertNull(artist)
    }

    @Test
    fun parseStreamTitle_handlesEmptyAndTrimsBeforeSeparatorLookup() {
        val (emptyTitle, emptyArtist) = StreamMetadataExtractor.parseStreamTitle("   ")
        assertNull(emptyTitle)
        assertNull(emptyArtist)

        // Trimming strips outer spaces before searching for " - ", so leading/trailing hyphens stay
        // in title.
        val (leadingTitle, leadingArtist) =
            StreamMetadataExtractor.parseStreamTitle(" - Only Title")
        assertEquals("- Only Title", leadingTitle)
        assertNull(leadingArtist)

        val (trailingTitle, trailingArtist) =
            StreamMetadataExtractor.parseStreamTitle("Only Artist - ")
        assertEquals("Only Artist -", trailingTitle)
        assertNull(trailingArtist)
    }

    @Test
    fun parseStreamTitle_splitsOnFirstSeparatorWhenMultipleExist() {
        val (title, artist) = StreamMetadataExtractor.parseStreamTitle("Artist - Song - Remix")
        assertEquals("Artist", artist)
        assertEquals("Song - Remix", title)
    }

    @Test
    fun extract_decodesUtf8AndWindows1252_andExtractsImageArtworkOnly() {
        val nonIcy = Metadata(object : Metadata.Entry {})
        assertNull(StreamMetadataExtractor.extract(nonIcy))

        // Valid UTF-8 + image URL with query params
        val utf8Raw = "StreamTitle='Beyoncé - Halo';".toByteArray(Charsets.UTF_8)
        val utf8Meta =
            Metadata(IcyInfo(utf8Raw, "Beyoncé - Halo", "https://cdn.example/cover.JPG?size=500"))
        val utf8Record = StreamMetadataExtractor.extract(utf8Meta)
        assertEquals("Halo", utf8Record?.title)
        assertEquals("Beyoncé", utf8Record?.artist)
        assertEquals("https://cdn.example/cover.JPG?size=500", utf8Record?.artwork)
        assertEquals("StreamTitle='Beyoncé - Halo';", utf8Record?.raw)

        // Invalid UTF-8 byte 0x92 (Windows-1252 right single quotation mark) falls back cleanly
        val win1252Raw = byteArrayOf(0x49, 0x74, 0x92.toByte(), 0x73) // "It's"
        val winMeta =
            Metadata(IcyInfo(win1252Raw, "Artist - It\u0092s", "https://example.com/station"))
        val winRecord = StreamMetadataExtractor.extract(winMeta)
        assertEquals("It\u2019s", winRecord?.title)
        assertEquals("Artist", winRecord?.artist)
        assertNull(winRecord?.artwork) // non-image URL
        assertEquals("https://example.com/station", winRecord?.url)
        assertEquals("It\u2019s", winRecord?.raw)

        // Empty IcyInfo with zero-length raw bytes still yields an empty-raw record (no
        // title/artist/url/artwork)
        val emptyRecord = StreamMetadataExtractor.extract(Metadata(IcyInfo(ByteArray(0), "", "")))
        assertNull(emptyRecord?.title)
        assertNull(emptyRecord?.artist)
        assertNull(emptyRecord?.artwork)
        assertNull(emptyRecord?.url)
        assertEquals("", emptyRecord?.raw)
    }
}
