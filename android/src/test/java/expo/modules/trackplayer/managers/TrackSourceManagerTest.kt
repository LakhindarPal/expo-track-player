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
    private var lastDelayMs: Long? = null
    private var scheduledTimeout: (() -> Unit)? = null
    private var cancelCount = 0

    private fun createManager(hasListener: Boolean = true): TrackSourceManager {
        requests.clear()
        resolved.clear()
        failed.clear()
        waitingCount = 0
        lastDelayMs = null
        scheduledTimeout = null
        cancelCount = 0
        return TrackSourceManager(
                onRequest = { requests.add(it) },
                onWaiting = { waitingCount++ },
                onResolved = { req, patch -> resolved.add(req to patch) },
                onFailed = { failed.add(it) },
                clock = { nowMs },
                schedule = { delayMs, action ->
                    lastDelayMs = delayMs
                    scheduledTimeout = action
                    { cancelCount++ }
                },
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
        val songA = AudioSource(id = "song-a", uri = "https://example.com/a.mp3")
        val songB = AudioSource(id = "song-b", uri = "https://example.com/b.mp3")
        assertTrue(manager.canRetryError(0, songA))

        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.ERROR,
            resumePositionMs = 12_000L,
            wasPlaying = true,
            errorCode = PlaybackErrorCode.NETWORK,
            errorMessage = "HTTP 403",
            source = songA,
        )
        assertEquals(1, waitingCount)
        assertEquals(1, requests.size)
        // Same track id moved to index 2 still remembers error retry was spent
        assertFalse(manager.canRetryError(2, songA))
        assertTrue(manager.canRetryError(0, songB))

        val reqId = requests[0].requestId
        manager.resolve("stale-id", TrackSourcePatch(uri = "https://example.com/bad.mp3"))
        assertTrue(resolved.isEmpty())

        manager.resolve(reqId, TrackSourcePatch(uri = "https://example.com/fresh.mp3"))
        assertEquals(1, resolved.size)
        assertEquals("https://example.com/fresh.mp3", resolved[0].second.uri)
        assertEquals(12_000L, resolved[0].first.resumePositionMs)

        // Resetting allows retry again on a fresh load
        manager.resetAttemptState()
        assertTrue(manager.canRetryError(0, songA))
    }

    @Test
    fun resolveNullOrBlank_failsAndCancelDropsPendingAndTimeoutWorks() {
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
        val expSource =
            AudioSource(id = "exp", uri = "https://example.com/exp.mp3", expiresAt = 1_000.0)
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = true,
            source = expSource,
        )
        val cancelledReqId = requests.last().requestId
        manager.cancel()
        assertNull(manager.pending)
        assertTrue(cancelCount >= 1)
        // Late resolve after cancel is ignored
        manager.resolve(cancelledReqId, TrackSourcePatch(uri = "https://example.com/late.mp3"))
        assertTrue(resolved.isEmpty())

        // resetProactiveAttempt allows proactive refresh again without wiping error guard
        assertNull(manager.needsProactiveRefresh(0, expSource))
        manager.resetProactiveAttempt(0, expSource)
        assertEquals(TrackSourceRequestReason.EXPIRED, manager.needsProactiveRefresh(0, expSource))

        // Safety timeout fails pending request and ignores late resolve
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = true,
            source = expSource,
        )
        val timedOutId = requests.last().requestId
        assertEquals(TrackSourceManager.TIMEOUT_MS, lastDelayMs)
        scheduledTimeout?.invoke()
        assertEquals(3, failed.size)
        manager.resolve(timedOutId, TrackSourcePatch(uri = "https://example.com/too-late.mp3"))
        assertTrue(resolved.isEmpty())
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

        // Proactive loop guard blocks re-request for same track until reset
        manager.request(
            index = 0,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = true,
            source = AudioSource(id = "1", uri = "https://example.com/1.mp3", expiresAt = 1_000.0),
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

        // 2-node cause cycle terminates cleanly (depth < 16 guard)
        val a = RuntimeException("a")
        val b = RuntimeException("b", a)
        a.initCause(b)
        val cyclicPlaybackError =
            PlaybackException("cycle", a, PlaybackException.ERROR_CODE_IO_UNSPECIFIED)
        assertFalse(TrackSourceManager.isAuthOrGoneHttpError(cyclicPlaybackError))
    }

    @Test
    fun cancelIfFrom_and_cancelIfInRange_onlyCancelMatchingPendingRequests() {
        val manager = createManager(hasListener = true)
        val track = AudioSource(id = "p", uri = "https://example.com/p.mp3", expiresAt = 1_000.0)
        manager.request(
            index = 2,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = true,
            source = track,
        )
        manager.cancelIfFrom(3)
        assertEquals(2, manager.pending?.index)
        manager.cancelIfInRange(0, 1)
        assertEquals(2, manager.pending?.index)
        manager.cancelIfInRange(1, 2)
        assertNull(manager.pending)
        assertEquals(TrackSourceRequestReason.EXPIRED, manager.needsProactiveRefresh(2, track))

        manager.request(
            index = 2,
            reason = TrackSourceRequestReason.EXPIRED,
            resumePositionMs = 0L,
            wasPlaying = true,
            source = track,
        )
        manager.cancelIfFrom(2)
        assertNull(manager.pending)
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
