package expo.modules.trackplayer.managers

import android.os.Handler
import android.os.Looper

/** Manages mutually exclusive wall-clock duration and after-tracks sleep timers on Android. */
internal class SleepTimerManager(
    private val onPause: () -> Unit,
    private val onPauseAtEndChanged: (Boolean) -> Unit,
    private val onStateChanged: (Map<String, Any?>?) -> Unit,
    private val onTriggered: (String) -> Unit,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val schedule: (delayMs: Long, action: () -> Unit) -> () -> Unit = defaultScheduler(),
) {
    private var cancelScheduled: (() -> Unit)? = null
    private var mode: String? = null
    private var endTimestampMs: Long? = null

    var remainingTracks: Int? = null
        private set

    val shouldPauseAtEnd: Boolean
        get() = mode == "tracks" && remainingTracks == 1

    fun startDuration(durationSeconds: Double) {
        if (!durationSeconds.isFinite() || durationSeconds <= 0.0) {
            clear()
            return
        }
        cancelScheduledOnly()
        remainingTracks = null
        onPauseAtEndChanged(false)

        val delayMs = (durationSeconds * 1000.0).toLong().coerceAtLeast(1L)
        val endMs = clock() + delayMs
        mode = "duration"
        endTimestampMs = endMs
        onStateChanged(mapOf("mode" to "duration", "endTimestamp" to endMs.toDouble()))

        cancelScheduled =
            schedule(delayMs) {
                cancelScheduled = null
                mode = null
                endTimestampMs = null
                remainingTracks = null
                onStateChanged(null)
                onPause()
                onTriggered("duration")
            }
    }

    fun startTracks(count: Int) {
        if (count < 1) {
            clear()
            return
        }
        cancelScheduledOnly()
        endTimestampMs = null
        mode = "tracks"
        remainingTracks = count
        onPauseAtEndChanged(count == 1)
        onStateChanged(mapOf("mode" to "tracks", "remainingTracks" to count))
    }

    /**
     * Decrements the active track counter on natural track completion. Returns `true` if the timer
     * hit zero and paused playback.
     */
    fun onTrackCompleted(hasNextOrRepeat: Boolean): Boolean {
        if (mode != "tracks") return false
        val current = remainingTracks ?: return false
        val nextRemaining = current - 1

        if (nextRemaining <= 0) {
            mode = null
            endTimestampMs = null
            remainingTracks = null
            onPauseAtEndChanged(false)
            onStateChanged(null)
            onPause()
            onTriggered("tracks")
            return true
        }

        if (!hasNextOrRepeat) {
            mode = null
            endTimestampMs = null
            remainingTracks = null
            onPauseAtEndChanged(false)
            onStateChanged(null)
            return false
        }

        remainingTracks = nextRemaining
        onPauseAtEndChanged(nextRemaining == 1)
        onStateChanged(mapOf("mode" to "tracks", "remainingTracks" to nextRemaining))
        return false
    }

    fun clear() {
        cancelScheduledOnly()
        val wasActive = mode != null
        mode = null
        endTimestampMs = null
        remainingTracks = null
        onPauseAtEndChanged(false)
        if (wasActive) {
            onStateChanged(null)
        }
    }

    private fun cancelScheduledOnly() {
        cancelScheduled?.invoke()
        cancelScheduled = null
    }

    companion object {
        private fun defaultScheduler(): (Long, () -> Unit) -> () -> Unit = { delayMs, action ->
            val handler = Handler(Looper.getMainLooper())
            val runnable = Runnable(action)
            handler.postDelayed(runnable, delayMs)
            val cancel: () -> Unit = { handler.removeCallbacks(runnable) }
            cancel
        }
    }
}
