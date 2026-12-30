package expo.modules.trackplayer.managers

import expo.modules.trackplayer.models.SleepTimerMode
import expo.modules.trackplayer.models.SleepTimerState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SleepTimerManagerTest {

    @Test
    fun durationMode_replacesAtomically_pauses_clearsAndTriggers() {
        var nowMs = 1_000L
        var paused = 0
        val states = mutableListOf<SleepTimerState?>()
        val triggered = mutableListOf<SleepTimerMode>()
        var scheduledAction: (() -> Unit)? = null
        var cancelledCount = 0

        val manager =
            SleepTimerManager(
                onPause = { paused++ },
                onPauseAtEndChanged = {},
                onStateChanged = { states.add(it) },
                onTriggered = { triggered.add(it) },
                clock = { nowMs },
                schedule = { _, action ->
                    scheduledAction = action
                    { cancelledCount++ }
                },
            )

        manager.startDuration(10.0)
        assertEquals(SleepTimerState.Duration(11_000.0), states.last())

        // Replacing duration cancels previous scheduled runnable
        nowMs = 2_000L
        manager.startDuration(5.0)
        assertEquals(1, cancelledCount)
        assertEquals(SleepTimerState.Duration(7_000.0), states.last())

        scheduledAction?.invoke()
        assertEquals(1, paused)
        assertEquals(listOf(SleepTimerMode.DURATION), triggered)
        assertNull(states.last())
    }

    @Test
    fun tracksMode_togglesPauseAtEnd_decrements_andStopsBeforeAdvance() {
        var paused = 0
        val pauseAtEndHistory = mutableListOf<Boolean>()
        val states = mutableListOf<SleepTimerState?>()
        val triggered = mutableListOf<SleepTimerMode>()

        val manager =
            SleepTimerManager(
                onPause = { paused++ },
                onPauseAtEndChanged = { pauseAtEndHistory.add(it) },
                onStateChanged = { states.add(it) },
                onTriggered = { triggered.add(it) },
            )

        manager.startTracks(2)
        assertFalse(manager.shouldPauseAtEnd)
        assertEquals(SleepTimerState.Tracks(2), states.last())

        // First completion decrements to 1 and enables pauseAtEndOfMediaItems
        assertFalse(manager.onTrackCompleted(hasNextOrRepeat = true))
        assertTrue(manager.shouldPauseAtEnd)
        assertEquals(SleepTimerState.Tracks(1), states.last())
        assertTrue(triggered.isEmpty())

        // Second completion triggers, disables pauseAtEnd, clears state, pauses
        assertTrue(manager.onTrackCompleted(hasNextOrRepeat = true))
        assertFalse(manager.shouldPauseAtEnd)
        assertNull(manager.remainingTracks)
        assertNull(states.last())
        assertEquals(1, paused)
        assertEquals(listOf(SleepTimerMode.TRACKS), triggered)
        assertEquals(listOf(false, true, false), pauseAtEndHistory)
    }

    @Test
    fun lastTrackWithoutRepeat_clearsSilentlyUnlessCounterHitZero() {
        var paused = 0
        val states = mutableListOf<SleepTimerState?>()
        val triggered = mutableListOf<SleepTimerMode>()

        val manager =
            SleepTimerManager(
                onPause = { paused++ },
                onPauseAtEndChanged = {},
                onStateChanged = { states.add(it) },
                onTriggered = { triggered.add(it) },
            )

        manager.startTracks(3)
        assertFalse(manager.onTrackCompleted(hasNextOrRepeat = false))
        assertNull(states.last())
        assertTrue(triggered.isEmpty())
        assertEquals(0, paused)

        manager.startTracks(1)
        assertTrue(manager.onTrackCompleted(hasNextOrRepeat = false))
        assertEquals(listOf(SleepTimerMode.TRACKS), triggered)
        assertEquals(1, paused)
    }

    @Test
    fun invalidInputsAndClear_resetCleanlyWithoutTriggering() {
        val states = mutableListOf<SleepTimerState?>()
        val triggered = mutableListOf<SleepTimerMode>()

        val manager =
            SleepTimerManager(
                onPause = {},
                onPauseAtEndChanged = {},
                onStateChanged = { states.add(it) },
                onTriggered = { triggered.add(it) },
                schedule = { _, _ -> {} },
            )

        manager.startTracks(1)
        manager.startDuration(0.0)
        assertNull(states.last())
        assertTrue(triggered.isEmpty())

        manager.startTracks(1)
        manager.startTracks(0)
        assertNull(states.last())

        val countBefore = states.size
        manager.clear()
        assertEquals(countBefore, states.size)
    }

    @Test
    fun replacingOrClearingTracksModeAtOne_resetsPauseAtEndToFalse() {
        val pauseAtEndHistory = mutableListOf<Boolean>()
        val manager =
            SleepTimerManager(
                onPause = {},
                onPauseAtEndChanged = { pauseAtEndHistory.add(it) },
                onStateChanged = {},
                onTriggered = {},
                schedule = { _, _ -> {} },
            )

        manager.startTracks(1)
        assertTrue(manager.shouldPauseAtEnd)

        manager.startDuration(10.0)
        assertFalse(manager.shouldPauseAtEnd)

        manager.startTracks(1)
        assertTrue(manager.shouldPauseAtEnd)

        manager.clear()
        assertFalse(manager.shouldPauseAtEnd)
        assertEquals(listOf(true, false, true, false), pauseAtEndHistory)
    }
}
