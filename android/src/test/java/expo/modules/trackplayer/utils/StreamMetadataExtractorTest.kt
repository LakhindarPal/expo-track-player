package expo.modules.trackplayer.utils

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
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
}
