package expo.modules.trackplayer.managers

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.PlaybackErrorCode
import expo.modules.trackplayer.models.TrackSourcePatch
import expo.modules.trackplayer.models.TrackSourceRequestReason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.mockito.Mockito.mock

@OptIn(UnstableApi::class)
class TrackSourceManagerTest {

    private var nowMs = 10_000L
    private val requests = mutableListOf<TrackSourceManager.Request>()
    private val resolved = mutableListOf<Pair<TrackSourceManager.Request, TrackSourcePatch>>()
    private val failed = mutableListOf<TrackSourceManager.Request>()
    private var waitingCount = 0

    private fun createManager(hasListener: Boolean = true): TrackSourceManager {
        requests.clear()
        resolved.clear()
        failed.clear()
        waitingCount = 0
        return TrackSourceManager(
                onRequest = { requests.add(it) },
                onWaiting = { waitingCount++ },
                onResolved = { req, patch -> resolved.add(req to patch) },
                onFailed = { failed.add(it) },
                clock = { nowMs },
            )
            .apply {
                this.hasListener = hasListener
            }
    }

    private fun httpError(code: Int): PlaybackException {
        val dataSpec = DataSpec.Builder().setUri(mock(Uri::class.java)).build()
        val cause =
            HttpDataSource.InvalidResponseCodeException(
                code,
                "HTTP $code",
                null,
                emptyMap(),
                dataSpec,
                ByteArray(0),
            )
        return PlaybackException(
            "HTTP $code",
            cause,
            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
        )
    }

    @Test
    fun needsProactiveRefresh_returnsOnlyWhenNeededAndListenerAttached() {
        val manager = createManager(hasListener = true)
        assertNull(
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3"),
            )
        )
        assertNull(
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 25_000.0),
            )
        )
        assertEquals(
            TrackSourceRequestReason.MISSING,
            manager.needsProactiveRefresh(0, AudioSource(id = "1", uri = "")),
        )
        assertEquals(
            TrackSourceRequestReason.EXPIRED,
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 19_000.0),
            ),
        )

        manager.hasListener = false
        assertNull(manager.needsProactiveRefresh(0, AudioSource(id = "1", uri = "")))
        assertNull(
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 1_000.0),
            )
        )
    }

    @Test
    fun isAuthOrGoneHttpError_matchesOnly401_403_410() {
        assertTrue(TrackSourceManager.isAuthOrGoneHttpError(httpError(401)))
        assertTrue(TrackSourceManager.isAuthOrGoneHttpError(httpError(403)))
        assertTrue(TrackSourceManager.isAuthOrGoneHttpError(httpError(410)))
        assertFalse(TrackSourceManager.isAuthOrGoneHttpError(httpError(404)))
        assertFalse(TrackSourceManager.isAuthOrGoneHttpError(httpError(500)))
    }

    @Test
    fun requestResolveAndRetryGuards_workCorrectly() {
        val manager = createManager(hasListener = true)
        assertTrue(manager.canRetryError(0))

        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.ERROR,
            resumePositionMs = 12_000L,
            wasPlaying = true,
            errorCode = PlaybackErrorCode.NETWORK,
            errorMessage = "HTTP 403",
        )
        assertEquals(1, waitingCount)
        assertEquals(1, requests.size)
        assertFalse(manager.canRetryError(0))
        assertTrue(manager.canRetryError(1))

        val reqId = requests[0].requestId
        manager.resolve("stale-id", TrackSourcePatch(uri = "https://example.com/bad.mp3"))
        assertTrue(resolved.isEmpty())

        manager.resolve(reqId, TrackSourcePatch(uri = "https://example.com/fresh.mp3"))
        assertEquals(1, resolved.size)
        assertEquals("https://example.com/fresh.mp3", resolved[0].second.uri)
        assertEquals(12_000L, resolved[0].first.resumePositionMs)

        // Resetting allows retry again on a fresh load
        manager.resetAttemptState()
        assertTrue(manager.canRetryError(0))
    }

    @Test
    fun resolveNullOrBlank_failsAndCancelDropsPending() {
        val manager = createManager(hasListener = true)
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.MISSING,
            resumePositionMs = 0L,
            wasPlaying = true,
        )
        manager.resolve(requests.last().requestId, null)
        assertEquals(1, failed.size)

        manager.resetAttemptState()
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.MISSING,
            resumePositionMs = 0L,
            wasPlaying = true,
        )
        manager.resolve(requests.last().requestId, TrackSourcePatch(uri = "   "))
        assertEquals(2, failed.size)

        manager.resetAttemptState()
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = true,
        )
        manager.cancel()
        assertNull(manager.pending)
    }

    @Test
    fun expiryBoundariesAndNonFiniteValues_behaveCorrectly() {
        val manager = createManager(hasListener = true)
        assertNull(manager.needsProactiveRefresh(0, null))
        assertEquals(
            TrackSourceRequestReason.MISSING,
            manager.needsProactiveRefresh(0, AudioSource(id = "1", uri = "   ")),
        )
        assertEquals(
            TrackSourceRequestReason.MISSING,
            manager.needsProactiveRefresh(0, AudioSource(id = "1", uri = null)),
        )
        assertEquals(
            TrackSourceRequestReason.EXPIRED,
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 20_000.0),
            ),
        )
        assertNull(
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 20_001.0),
            )
        )
        assertNull(
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = Double.NaN),
            )
        )
        assertNull(
            manager.needsProactiveRefresh(
                0,
                AudioSource(
                    id = "1",
                    uri = "https://example.com/1.mp3",
                    expiresAt = Double.POSITIVE_INFINITY,
                ),
            )
        )

        // Proactive loop guard blocks re-request for same index until reset
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = true,
        )
        assertNull(
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 1_000.0),
            )
        )
        manager.resetAttemptState()
        assertEquals(
            TrackSourceRequestReason.EXPIRED,
            manager.needsProactiveRefresh(
                0,
                AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 1_000.0),
            ),
        )
    }

    @Test
    fun isAuthOrGoneHttpError_walksNestedCauseAndRejectsNonHttpErrors() {
        val wrapped403 =
            PlaybackException(
                "wrapped",
                RuntimeException(
                    HttpDataSource.InvalidResponseCodeException(
                        403,
                        "Forbidden",
                        null,
                        emptyMap(),
                        DataSpec.Builder().setUri(mock(Uri::class.java)).build(),
                        ByteArray(0),
                    )
                ),
                PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
            )
        assertTrue(TrackSourceManager.isAuthOrGoneHttpError(wrapped403))

        val plainError =
            PlaybackException("network down", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED)
        assertFalse(TrackSourceManager.isAuthOrGoneHttpError(plainError))
    }

    @Test
    fun duplicateResolveIgnored_pendingSuperseded_andPatchFieldsPreserved() {
        val manager = createManager(hasListener = true)
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = false,
        )
        val firstId = requests[0].requestId

        // New request supersedes the previous pending request
        manager.request(
            index = 1,
            reason = TrackSourceRequestReason.MISSING,
            resumePositionMs = 5_000L,
            wasPlaying = false,
        )
        val secondId = requests[1].requestId

        manager.resolve(firstId, TrackSourcePatch(uri = "https://example.com/stale.mp3"))
        assertTrue(resolved.isEmpty())

        val patch =
            TrackSourcePatch(
                uri = "https://example.com/fresh.mp3",
                headers = mapOf("Authorization" to "Bearer token"),
                mimeType = "audio/mpeg",
                expiresAt = 99_000.0,
            )
        manager.resolve(secondId, patch)
        manager.resolve(secondId, TrackSourcePatch(uri = "https://example.com/dup.mp3"))

        assertEquals(1, resolved.size)
        assertEquals(false, resolved[0].first.wasPlaying)
        assertEquals(5_000L, resolved[0].first.resumePositionMs)
        assertEquals(patch.uri, resolved[0].second.uri)
        assertEquals(patch.headers, resolved[0].second.headers)
        assertEquals(patch.mimeType, resolved[0].second.mimeType)
        assertEquals(patch.expiresAt, resolved[0].second.expiresAt)
    }
}
