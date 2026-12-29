package expo.modules.trackplayer.utils

import androidx.media3.common.MediaMetadata
import androidx.media3.common.Metadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.metadata.icy.IcyInfo
import expo.modules.trackplayer.models.IcyMetadataRecord
import java.nio.charset.Charset

@UnstableApi
internal object StreamMetadataExtractor {
    private val IMAGE_EXTENSIONS = listOf(".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp")

    // Windows-1252 C1 control byte replacements for ISO-8859-1 decoded ICY strings
    private val WINDOWS_1252_C1 =
        mapOf(
            '\u0080' to '\u20AC',
            '\u0082' to '\u201A',
            '\u0083' to '\u0192',
            '\u0084' to '\u201E',
            '\u0085' to '\u2026',
            '\u0086' to '\u2020',
            '\u0087' to '\u2021',
            '\u0088' to '\u02C6',
            '\u0089' to '\u2030',
            '\u008A' to '\u0160',
            '\u008B' to '\u2039',
            '\u008C' to '\u0152',
            '\u008E' to '\u017D',
            '\u0091' to '\u2018',
            '\u0092' to '\u2019',
            '\u0093' to '\u201C',
            '\u0094' to '\u201D',
            '\u0095' to '\u2022',
            '\u0096' to '\u2013',
            '\u0097' to '\u2014',
            '\u0098' to '\u02DC',
            '\u0099' to '\u2122',
            '\u009A' to '\u0161',
            '\u009B' to '\u203A',
            '\u009C' to '\u0153',
            '\u009E' to '\u017E',
            '\u009F' to '\u0178',
        )

    fun extract(metadata: Metadata): IcyMetadataRecord? {
        val builder = MediaMetadata.Builder()
        var icyUrl: String? = null
        var rawPayload: String? = null

        for (i in 0 until metadata.length()) {
            val entry = metadata.get(i)
            entry.populateMediaMetadata(builder)
            if (entry is IcyInfo) {
                entry.url?.takeIf { it.isNotEmpty() }?.let { icyUrl = it }
                entry.rawMetadata?.let { rawBytes ->
                    rawPayload = decodeIcyBytes(rawBytes)
                }
            }
        }

        val built = builder.build()
        var title = built.title?.toString()?.let(::repairWindows1252)
        var artist = built.artist?.toString()?.let(::repairWindows1252)

        if (artist == null && title != null) {
            val (parsedTitle, parsedArtist) = parseStreamTitle(title)
            title = parsedTitle
            artist = parsedArtist
        }

        val album = built.albumTitle?.toString()?.let(::repairWindows1252)
        val artwork = built.artworkUri?.toString() ?: icyUrl?.takeIf(::looksLikeImageUrl)

        if (
            title == null &&
                artist == null &&
                album == null &&
                artwork == null &&
                icyUrl == null &&
                rawPayload == null
        ) {
            return null
        }

        return IcyMetadataRecord(
            title = title,
            artist = artist,
            album = album,
            artwork = artwork,
            url = icyUrl,
            raw = rawPayload,
        )
    }

    fun parseStreamTitle(raw: String): Pair<String?, String?> {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null to null
        val sep = trimmed.indexOf(" - ")
        if (sep >= 0) {
            val artist = trimmed.substring(0, sep).trim()
            val title = trimmed.substring(sep + 3).trim()
            return (title.takeIf { it.isNotEmpty() }) to (artist.takeIf { it.isNotEmpty() })
        }
        return trimmed to null
    }

    private fun decodeIcyBytes(bytes: ByteArray): String {
        val utf8 = String(bytes, Charsets.UTF_8)
        return if (!utf8.contains('\uFFFD')) {
            utf8
        } else {
            repairWindows1252(String(bytes, Charset.forName("ISO-8859-1")))
        }
    }

    private fun repairWindows1252(value: String): String {
        val sb = StringBuilder(value.length)
        for (ch in value) {
            sb.append(WINDOWS_1252_C1[ch] ?: ch)
        }
        return sb.toString()
    }

    private fun looksLikeImageUrl(url: String): Boolean {
        val clean = url.substringBefore('#').substringBefore('?').lowercase()
        return IMAGE_EXTENSIONS.any { clean.endsWith(it) }
    }
}
