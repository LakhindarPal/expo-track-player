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
    private val schedule: (delayMs: Long, action: () -> Unit) -> () -> Unit = defaultScheduler(),
) {
    data class Request(
        val requestId: String,
        val index: Int,
        val reason: TrackSourceRequestReason,
        var resumePositionMs: Long,
        var wasPlaying: Boolean,
        val errorCode: PlaybackErrorCode? = null,
        val errorMessage: String? = null,
    )

    var hasListener: Boolean = false
    var pending: Request? = null
        private set

    private var attemptedProactiveKey: String? = null
    private var attemptedErrorKey: String? = null

    private var cancelTimeout: (() -> Unit)? = null

    private fun sourceKey(index: Int, source: AudioSource?): String =
        source?.id?.takeIf { it.isNotEmpty() }?.let { "id:$it" } ?: "idx:$index"

    fun needsProactiveRefresh(
        index: Int,
        source: AudioSource?,
        nowMs: Long = clock(),
    ): TrackSourceRequestReason? {
        if (!hasListener || source == null || attemptedProactiveKey == sourceKey(index, source)) {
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

    fun canRetryError(index: Int, source: AudioSource? = null): Boolean =
        hasListener && index >= 0 && attemptedErrorKey != sourceKey(index, source)

    fun request(
        index: Int,
        reason: TrackSourceRequestReason,
        resumePositionMs: Long,
        wasPlaying: Boolean,
        errorCode: PlaybackErrorCode? = null,
        errorMessage: String? = null,
        source: AudioSource? = null,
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
        val key = sourceKey(index, source)
        if (reason == TrackSourceRequestReason.ERROR) {
            attemptedErrorKey = key
        } else {
            attemptedProactiveKey = key
        }
        onWaiting()
        onRequest(req)
        scheduleTimeout(req.requestId)
    }

    fun resolve(requestId: String, patch: TrackSourcePatch?) {
        val req = pending ?: return
        if (req.requestId != requestId) return
        clearPending()
        if (
            patch == null ||
                (req.reason == TrackSourceRequestReason.MISSING && patch.uri.isNullOrBlank()) ||
                (patch.uri != null && patch.uri.isBlank())
        ) {
            onFailed(req)
            return
        }
        onResolved(req, patch)
    }

    fun cancel() {
        clearPending()
    }

    fun cancelIfFrom(fromIndex: Int) {
        val req = pending ?: return
        if (req.index >= fromIndex) {
            cancel()
            resetAttemptState()
        }
    }

    fun cancelIfInRange(low: Int, high: Int) {
        val req = pending ?: return
        if (req.index in low..high) {
            cancel()
            resetAttemptState()
        }
    }

    fun resetAttemptState() {
        attemptedProactiveKey = null
        attemptedErrorKey = null
    }

    fun resetProactiveAttempt(index: Int, source: AudioSource?) {
        if (attemptedProactiveKey == sourceKey(index, source)) {
            attemptedProactiveKey = null
        }
    }

    private fun scheduleTimeout(requestId: String) {
        cancelTimeout =
            schedule(TIMEOUT_MS) {
                cancelTimeout = null
                val req = pending
                if (req?.requestId == requestId) {
                    clearPending()
                    onFailed(req)
                }
            }
    }

    private fun clearPending() {
        cancelTimeout?.invoke()
        cancelTimeout = null
        pending = null
    }

    companion object {
        private const val EXPIRY_LEAD_MS = 10_000L
        internal const val TIMEOUT_MS = 10_000L
        private val RETRYABLE_HTTP_CODES = setOf(401, 403, 410)
        private val mainHandler by lazy { Handler(Looper.getMainLooper()) }

        private fun defaultScheduler(): (Long, () -> Unit) -> () -> Unit = { delayMs, action ->
            val runnable = Runnable(action)
            mainHandler.postDelayed(runnable, delayMs)
            val cancel: () -> Unit = { mainHandler.removeCallbacks(runnable) }
            cancel
        }

        fun isAuthOrGoneHttpError(error: PlaybackException): Boolean {
            var current: Throwable? = error
            var depth = 0
            while (current != null && depth < 16) {
                if (
                    current is HttpDataSource.InvalidResponseCodeException &&
                        current.responseCode in RETRYABLE_HTTP_CODES
                ) {
                    return true
                }
                current = current.cause
                depth++
            }
            return false
        }
    }
}
