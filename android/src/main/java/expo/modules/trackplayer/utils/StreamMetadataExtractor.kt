package expo.modules.trackplayer.utils

import androidx.media3.common.Metadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.metadata.icy.IcyInfo
import expo.modules.trackplayer.models.IcyMetadataRecord
import java.nio.charset.Charset

@UnstableApi
internal object StreamMetadataExtractor {
    private val IMAGE_EXTENSIONS = listOf(".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp")
    private val ISO_8859_1: Charset = Charsets.ISO_8859_1

    fun extract(metadata: Metadata): IcyMetadataRecord? {
        var title: String? = null
        var artist: String? = null
        var icyUrl: String? = null
        var rawPayload: String? = null
        var foundIcy = false

        for (i in 0 until metadata.length()) {
            val entry = metadata.get(i) as? IcyInfo ?: continue
            foundIcy = true
            entry.title
                ?.takeIf { it.isNotEmpty() }
                ?.let { rawTitle ->
                    val repaired = repairWindows1252(rawTitle)
                    val (parsedTitle, parsedArtist) = parseStreamTitle(repaired)
                    title = parsedTitle
                    artist = parsedArtist
                }
            entry.url?.takeIf { it.isNotEmpty() }?.let { icyUrl = it }
            entry.rawMetadata?.let { rawBytes ->
                rawPayload = decodeIcyBytes(rawBytes)
            }
        }

        if (!foundIcy) {
            return null
        }

        val artwork = icyUrl?.takeIf(::looksLikeImageUrl)
        if (
            title == null &&
                artist == null &&
                artwork == null &&
                icyUrl == null &&
                rawPayload == null
        ) {
            return null
        }

        return IcyMetadataRecord(
            title = title,
            artist = artist,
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
            repairWindows1252(String(bytes, ISO_8859_1))
        }
    }

    private fun windows1252Char(ch: Char): Char =
        when (ch) {
            '\u0080' -> '\u20AC'
            '\u0082' -> '\u201A'
            '\u0083' -> '\u0192'
            '\u0084' -> '\u201E'
            '\u0085' -> '\u2026'
            '\u0086' -> '\u2020'
            '\u0087' -> '\u2021'
            '\u0088' -> '\u02C6'
            '\u0089' -> '\u2030'
            '\u008A' -> '\u0160'
            '\u008B' -> '\u2039'
            '\u008C' -> '\u0152'
            '\u008E' -> '\u017D'
            '\u0091' -> '\u2018'
            '\u0092' -> '\u2019'
            '\u0093' -> '\u201C'
            '\u0094' -> '\u201D'
            '\u0095' -> '\u2022'
            '\u0096' -> '\u2013'
            '\u0097' -> '\u2014'
            '\u0098' -> '\u02DC'
            '\u0099' -> '\u2122'
            '\u009A' -> '\u0161'
            '\u009B' -> '\u203A'
            '\u009C' -> '\u0153'
            '\u009E' -> '\u017E'
            '\u009F' -> '\u0178'
            else -> ch
        }

    private fun repairWindows1252(value: String): String {
        // Fast path: avoid allocating StringBuilder when there are no C1 control chars (0x80..0x9F)
        var needsRepair = false
        for (i in value.indices) {
            if (value[i] in '\u0080'..'\u009F') {
                needsRepair = true
                break
            }
        }
        if (!needsRepair) return value

        val sb = StringBuilder(value.length)
        for (i in value.indices) {
            sb.append(windows1252Char(value[i]))
        }
        return sb.toString()
    }

    private fun looksLikeImageUrl(url: String): Boolean {
        val clean = url.substringBefore('#').substringBefore('?').lowercase()
        return IMAGE_EXTENSIONS.any { clean.endsWith(it) }
    }
}
