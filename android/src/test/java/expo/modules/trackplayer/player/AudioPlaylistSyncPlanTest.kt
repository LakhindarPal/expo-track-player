package expo.modules.trackplayer.player

import androidx.media3.common.util.UnstableApi
import expo.modules.trackplayer.models.AudioSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@UnstableApi
class AudioPlaylistSyncPlanTest {

    @Test
    fun sameTrackShifted_keepsStateIntact_butRetriesRefreshAndEvaluatesAutoplay() {
        val active = AudioSource(id = "song-1", uri = "https://example.com/1.mp3")
        val plan =
            AudioPlaylist.computeMutationSyncPlan(
                forceEmit = false,
                previousSourceRef = active,
                previousIndex = 2,
                previousId = "song-1",
                newSource = active,
                newIndex = 0,
                newId = "song-1",
                retryPendingRefresh = true,
            )

        assertTrue(plan.sameTrackShifted)
        assertFalse(plan.activeChanged)
        assertTrue(plan.shouldRetryRefresh)
        assertTrue(plan.shouldEvaluateAutoplay)
    }

    @Test
    fun sameTrackShifted_withoutRetry_stillEvaluatesAutoplayWhenTailChanges() {
        val active = AudioSource(id = "song-1", uri = "https://example.com/1.mp3")
        val plan =
            AudioPlaylist.computeMutationSyncPlan(
                forceEmit = false,
                previousSourceRef = active,
                previousIndex = 1,
                previousId = "song-1",
                newSource = active,
                newIndex = 1,
                newId = "song-1",
                retryPendingRefresh = false,
            )

        assertTrue(plan.sameTrackShifted)
        assertFalse(plan.activeChanged)
        assertFalse(plan.shouldRetryRefresh)
        assertTrue(plan.shouldEvaluateAutoplay)
    }

    @Test
    fun replacedInstanceWithSameId_orForceEmit_marksActiveChanged() {
        val oldRef = AudioSource(id = "song-1", uri = "https://example.com/old.mp3")
        val newRef = AudioSource(id = "song-1", uri = "https://example.com/new.mp3")

        val replaced =
            AudioPlaylist.computeMutationSyncPlan(
                forceEmit = false,
                previousSourceRef = oldRef,
                previousIndex = 0,
                previousId = "song-1",
                newSource = newRef,
                newIndex = 0,
                newId = "song-1",
                retryPendingRefresh = false,
            )
        assertFalse(replaced.sameTrackShifted)
        assertFalse(replaced.activeChanged) // same index & id

        val forced =
            AudioPlaylist.computeMutationSyncPlan(
                forceEmit = true,
                previousSourceRef = oldRef,
                previousIndex = 0,
                previousId = "song-1",
                newSource = oldRef,
                newIndex = 0,
                newId = "song-1",
                retryPendingRefresh = false,
            )
        assertFalse(forced.sameTrackShifted)
        assertTrue(forced.activeChanged)
        assertTrue(forced.shouldRetryRefresh)
        assertTrue(forced.shouldEvaluateAutoplay)

        val differentTrack =
            AudioPlaylist.computeMutationSyncPlan(
                forceEmit = false,
                previousSourceRef = oldRef,
                previousIndex = 0,
                previousId = "song-1",
                newSource = AudioSource(id = "song-2", uri = "https://example.com/2.mp3"),
                newIndex = 0,
                newId = "song-2",
                retryPendingRefresh = false,
            )
        assertEquals(false, differentTrack.sameTrackShifted)
        assertTrue(differentTrack.activeChanged)
        assertTrue(differentTrack.shouldEvaluateAutoplay)
    }
}
