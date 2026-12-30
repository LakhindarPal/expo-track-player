package expo.modules.trackplayer.managers

import android.os.Handler
import android.os.Looper
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.PlaybackErrorCode
import expo.modules.trackplayer.models.TrackSourcePatch
import expo.modules.trackplayer.models.TrackSourceRequestReason
import java.util.UUID

/**
 * Manages lazy/expiring `Event.TrackSourceRequested` resolution on Android. Zero JS overhead for
 * normal tracks with a valid, unexpired URI.
 */
@UnstableApi
internal class TrackSourceManager(
    private val onRequest: (Request) -> Unit,
    private val onWaiting: () -> Unit,
    private val onResolved: (Request, TrackSourcePatch) -> Unit,
    private val onFailed: (Request) -> Unit,
    private val clock: () -> Long = { System.currentTimeMillis() },
) {
    data class Request(
        val requestId: String,
        val index: Int,
        val reason: TrackSourceRequestReason,
        val resumePositionMs: Long,
        val wasPlaying: Boolean,
        val errorCode: PlaybackErrorCode? = null,
        val errorMessage: String? = null,
    )

    var hasListener: Boolean = false
    var pending: Request? = null
        private set

    private var attemptedProactiveForIndex: Int? = null
    private var attemptedErrorForIndex: Int? = null

    private val handler = Handler(Looper.getMainLooper())
    private var timeoutRunnable: Runnable? = null

    fun needsProactiveRefresh(
        index: Int,
        source: AudioSource?,
        nowMs: Long = clock(),
    ): TrackSourceRequestReason? {
        if (!hasListener || source == null || attemptedProactiveForIndex == index) {
            return null
        }
        if (source.uri.isNullOrBlank()) {
            return TrackSourceRequestReason.MISSING
        }
        val expiresAt = source.expiresAt
        if (expiresAt != null && expiresAt.isFinite() && nowMs >= expiresAt - EXPIRY_LEAD_MS) {
            return TrackSourceRequestReason.EXPIRED
        }
        return null
    }

    fun canRetryError(index: Int): Boolean =
        hasListener && index >= 0 && attemptedErrorForIndex != index

    fun request(
        index: Int,
        reason: TrackSourceRequestReason,
        resumePositionMs: Long,
        wasPlaying: Boolean,
        errorCode: PlaybackErrorCode? = null,
        errorMessage: String? = null,
    ) {
        cancel()
        val req =
            Request(
                requestId = UUID.randomUUID().toString(),
                index = index,
                reason = reason,
                resumePositionMs = resumePositionMs,
                wasPlaying = wasPlaying,
                errorCode = errorCode,
                errorMessage = errorMessage,
            )
        pending = req
        if (reason == TrackSourceRequestReason.ERROR) {
            attemptedErrorForIndex = index
        } else {
            attemptedProactiveForIndex = index
        }
        onWaiting()
        onRequest(req)
        scheduleTimeout(req.requestId)
    }

    fun resolve(requestId: String, patch: TrackSourcePatch?) {
        val req = pending ?: return
        if (req.requestId != requestId) return
        clearPending()
        if (patch == null || (patch.uri != null && patch.uri.isBlank())) {
            onFailed(req)
            return
        }
        onResolved(req, patch)
    }

    fun cancel() {
        clearPending()
    }

    fun resetAttemptState() {
        attemptedProactiveForIndex = null
        attemptedErrorForIndex = null
    }

    private fun scheduleTimeout(requestId: String) {
        val runnable = Runnable {
            val req = pending
            if (req?.requestId == requestId) {
                clearPending()
                onFailed(req)
            }
        }
        timeoutRunnable = runnable
        handler.postDelayed(runnable, TIMEOUT_MS)
    }

    private fun clearPending() {
        timeoutRunnable?.let(handler::removeCallbacks)
        timeoutRunnable = null
        pending = null
    }

    companion object {
        private const val EXPIRY_LEAD_MS = 10_000L
        private const val TIMEOUT_MS = 10_000L
        private val RETRYABLE_HTTP_CODES = setOf(401, 403, 410)

        fun isAuthOrGoneHttpError(error: PlaybackException): Boolean {
            var current: Throwable? = error
            while (current != null) {
                if (
                    current is HttpDataSource.InvalidResponseCodeException &&
                        current.responseCode in RETRYABLE_HTTP_CODES
                ) {
                    return true
                }
                current = current.cause
            }
            return false
        }
    }
}
