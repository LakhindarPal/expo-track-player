package expo.modules.trackplayer.managers

import android.os.Handler
import android.os.Looper
import expo.modules.trackplayer.models.SleepTimerMode
import expo.modules.trackplayer.models.SleepTimerState

/** Manages mutually exclusive wall-clock duration and after-tracks sleep timers on Android. */
internal class SleepTimerManager(
    private val onPause: () -> Unit,
    private val onPauseAtEndChanged: (Boolean) -> Unit,
    private val onStateChanged: (SleepTimerState?) -> Unit,
    private val onTriggered: (SleepTimerMode) -> Unit,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val schedule: (delayMs: Long, action: () -> Unit) -> () -> Unit = defaultScheduler(),
) {
    private var cancelScheduled: (() -> Unit)? = null
    private var state: SleepTimerState? = null

    val remainingTracks: Int?
        get() = (state as? SleepTimerState.Tracks)?.remainingTracks

    val shouldPauseAtEnd: Boolean
        get() = (state as? SleepTimerState.Tracks)?.remainingTracks == 1

    fun startDuration(durationSeconds: Double) {
        if (!durationSeconds.isFinite() || durationSeconds <= 0.0) {
            clear()
            return
        }
        cancelScheduledOnly()
        onPauseAtEndChanged(false)

        val delayMsDouble = durationSeconds * 1000.0
        val delayMs =
            if (!delayMsDouble.isFinite() || delayMsDouble >= MAX_DELAY_MS.toDouble()) {
                MAX_DELAY_MS
            } else {
                delayMsDouble.toLong().coerceAtLeast(1L)
            }
        val now = clock()
        val endMs = if (Long.MAX_VALUE - now < delayMs) Long.MAX_VALUE else now + delayMs
        val nextState = SleepTimerState.Duration(endMs.toDouble())
        state = nextState
        onStateChanged(nextState)

        cancelScheduled =
            schedule(delayMs) {
                cancelScheduled = null
                state = null
                onStateChanged(null)
                onPause()
                onTriggered(SleepTimerMode.DURATION)
            }
    }

    fun startTracks(count: Int) {
        if (count < 1) {
            clear()
            return
        }
        cancelScheduledOnly()
        val nextState = SleepTimerState.Tracks(count)
        state = nextState
        onPauseAtEndChanged(count == 1)
        onStateChanged(nextState)
    }

    /**
     * Decrements the active track counter on natural track completion. Returns `true` if the timer
     * hit zero and paused playback.
     */
    fun onTrackCompleted(hasNextOrRepeat: Boolean): Boolean {
        val current = (state as? SleepTimerState.Tracks)?.remainingTracks ?: return false
        val nextRemaining = current - 1

        if (nextRemaining <= 0) {
            state = null
            onPauseAtEndChanged(false)
            onStateChanged(null)
            onPause()
            onTriggered(SleepTimerMode.TRACKS)
            return true
        }

        if (!hasNextOrRepeat) {
            state = null
            onPauseAtEndChanged(false)
            onStateChanged(null)
            return false
        }

        val nextState = SleepTimerState.Tracks(nextRemaining)
        state = nextState
        onPauseAtEndChanged(nextRemaining == 1)
        onStateChanged(nextState)
        return false
    }

    fun clear() {
        cancelScheduledOnly()
        val wasActive = state != null
        state = null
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
        private const val MAX_DELAY_MS = 365L * 24L * 60L * 60L * 1000L
        private val mainHandler by lazy { Handler(Looper.getMainLooper()) }

        private fun defaultScheduler(): (Long, () -> Unit) -> () -> Unit = { delayMs, action ->
            val runnable = Runnable(action)
            mainHandler.postDelayed(runnable, delayMs)
            val cancel: () -> Unit = { mainHandler.removeCallbacks(runnable) }
            cancel
        }
    }
}
