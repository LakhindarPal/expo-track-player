package expo.modules.trackplayer.managers

import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.preload.DefaultPreloadManager
import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.LoopMode
import expo.modules.trackplayer.models.TrackPlayerEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.mockito.Mockito.clearInvocations
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`

@OptIn(UnstableApi::class)
class AutoplayManagerTest {

    private lateinit var preloadManager: DefaultPreloadManager
    private lateinit var player: ExoPlayer
    private lateinit var mockMediaItem: MediaItem

    private val emittedEvents = mutableListOf<TrackPlayerEvent>()
    private val promoted = mutableListOf<Triple<AudioSource, MediaItem, Boolean>>()
    private var bufferingWaitCount = 0
    private var waitEndedWithoutTrackCount = 0
    private var createMediaItemOverride: (AudioSource) -> MediaItem? = { source ->
        MediaItem.Builder().setMediaId(source.id ?: source.uri ?: "").setTag(Any()).build()
    }
    private var lastScheduledDelayMs: Long? = null
    private var scheduledWaitAction: (() -> Unit)? = null
    private var waitCancelledCount = 0
    private var startPromotedCalls = mutableListOf<Pair<Int, ExoPlayer>>()
    private var useStartPromotedCallback = false

    private lateinit var manager: AutoplayManager

    @Before
    fun setUp() {
        preloadManager = mock(DefaultPreloadManager::class.java)
        player = mock(ExoPlayer::class.java)
        mockMediaItem = MediaItem.Builder().setMediaId("mock").setTag(Any()).build()
        `when`(player.mediaItemCount).thenReturn(2)
        `when`(player.currentMediaItemIndex).thenReturn(1)
        `when`(player.playbackState).thenReturn(ExoPlayer.STATE_READY)

        emittedEvents.clear()
        promoted.clear()
        bufferingWaitCount = 0
        waitEndedWithoutTrackCount = 0
        lastScheduledDelayMs = null
        scheduledWaitAction = null
        waitCancelledCount = 0
        startPromotedCalls.clear()
        useStartPromotedCallback = false
        createMediaItemOverride = { source ->
            MediaItem.Builder().setMediaId(source.id ?: source.uri ?: "").setTag(Any()).build()
        }

        manager =
            AutoplayManager(
                preloadManager = preloadManager,
                createMediaItem = { source -> createMediaItemOverride(source) },
                emitEvent = { event -> emittedEvents.add(event) },
                onPromoteToQueue = { source, item, staged ->
                    promoted.add(Triple(source, item, staged))
                },
                onEmitBufferingForWait = { bufferingWaitCount++ },
                onWaitEndedWithoutTrack = { waitEndedWithoutTrackCount++ },
                onStartPromotedTrack = { idx, p ->
                    if (useStartPromotedCallback) {
                        startPromotedCalls.add(idx to p)
                    } else {
                        p.seekToDefaultPosition(idx)
                        p.prepare()
                        p.play()
                    }
                },
                schedule = { delayMs, action ->
                    lastScheduledDelayMs = delayMs
                    scheduledWaitAction = action
                    { waitCancelledCount++ }
                },
            )
    }

    private fun track(id: String) = AudioSource(id = id, uri = "https://example.com/$id.mp3")

    private fun requestAutoplay(current: AudioSource = track("last")): String {
        manager.onTrackOrOrderChanged(
            player = player,
            currentIndex = 1,
            currentTrack = current,
            isLastInPlaybackOrder = true,
            loopMode = LoopMode.AUTOPLAY,
        )
        val event = emittedEvents.last() as TrackPlayerEvent.AutoplayTrackRequested
        return event.requestId
    }

    @Test
    fun doesNotRequest_whenNotAutoplayOrNotLastOrInvalidIndex() {
        manager.onTrackOrOrderChanged(player, 1, track("t1"), true, LoopMode.QUEUE)
        manager.onTrackOrOrderChanged(player, -1, null, true, LoopMode.AUTOPLAY)
        manager.onTrackOrOrderChanged(player, 0, track("t0"), false, LoopMode.AUTOPLAY)

        assertTrue(emittedEvents.isEmpty())
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
    }

    @Test
    fun deduplicatesRequestForSameTrackAndQueueVersion_andReRequestsAfterBump() {
        val current = track("last")
        val req1 = requestAutoplay(current)
        manager.onTrackOrOrderChanged(player, 1, current, true, LoopMode.AUTOPLAY)
        assertEquals(1, emittedEvents.size)

        manager.bumpQueueVersion()
        val req2 = requestAutoplay(current)
        assertEquals(2, emittedEvents.size)
        assertTrue(req1 != req2)

        // Duplicate track id at a different currentIndex triggers a fresh request
        manager.onTrackOrOrderChanged(player, 2, current, true, LoopMode.AUTOPLAY)
        assertEquals(3, emittedEvents.size)
    }

    @Test
    fun ignoresStaleRequestId_andPreloadsOnValidResponse() {
        val reqId = requestAutoplay()
        val rec = track("rec")

        manager.setAutoplayTrack("stale-id", rec, player)
        assertEquals(AutoplayManager.State.REQUESTED, manager.state)
        assertNull(manager.pendingSource)

        createMediaItemOverride = { mockMediaItem }
        manager.setAutoplayTrack(reqId, rec, player)
        assertEquals(AutoplayManager.State.PRELOADING, manager.state)
        assertEquals("rec", manager.pendingSource?.id)
        verify(preloadManager).add(mockMediaItem, 0)

        // Duplicate call with same reqId after entering PRELOADING is ignored
        manager.setAutoplayTrack(reqId, track("dup"), player)
        assertEquals("rec", manager.pendingSource?.id)
    }

    @Test
    fun decliningOrUnresolvableTrack_exhaustsWhenIdle_andEndsWhenWaiting() {
        val req1 = requestAutoplay()
        manager.setAutoplayTrack(req1, null, player)
        assertEquals(AutoplayManager.State.EXHAUSTED, manager.state)
        assertEquals(0, waitEndedWithoutTrackCount)
        assertFalse(manager.onQueueEndedFallback(player))

        manager.cancel(player)
        val req2 = requestAutoplay()
        assertTrue(manager.onManualNext(player))
        assertEquals(AutoplayManager.State.WAITING_FOR_NEXT, manager.state)
        assertEquals(1, bufferingWaitCount)
        // Idempotent while already waiting
        assertTrue(manager.onManualNext(player))
        assertEquals(1, bufferingWaitCount)

        manager.setAutoplayTrack(req2, null, player)
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
        assertEquals(1, waitEndedWithoutTrackCount)

        // Unresolvable media item while waiting also ends cleanly
        val req3 = requestAutoplay()
        createMediaItemOverride = { null }
        assertTrue(manager.onManualNext(player))
        manager.setAutoplayTrack(req3, track("bad"), player)
        assertEquals(AutoplayManager.State.EXHAUSTED, manager.state)
        assertEquals(2, waitEndedWithoutTrackCount)
    }

    @Test
    fun commitWindowStagesTailItem_rollbackRemovesIt_andTransitionPromotes() {
        createMediaItemOverride = { mockMediaItem }
        val reqId = requestAutoplay()
        manager.setAutoplayTrack(reqId, track("rec"), player)
        assertEquals(AutoplayManager.State.PRELOADING, manager.state)

        // Outside commit window -> stays preloading
        manager.onProgress(
            positionMs = 5_000L,
            durationMs = 10_000L,
            isPlaying = true,
            player = player,
        )
        assertEquals(AutoplayManager.State.PRELOADING, manager.state)

        // Inside 2s commit window while playing -> stages at tail
        manager.onProgress(
            positionMs = 8_500L,
            durationMs = 10_000L,
            isPlaying = true,
            player = player,
        )
        assertEquals(AutoplayManager.State.STAGED, manager.state)
        assertTrue(manager.isStagedItem(2))
        assertTrue(manager.isStagedMediaItem(mockMediaItem))
        assertFalse(manager.isStagedMediaItem(null))
        verify(player).addMediaItem(2, mockMediaItem)

        // Seek back beyond 3s -> rolls back staged item while keeping preload warm
        `when`(player.mediaItemCount).thenReturn(3)
        manager.onProgress(
            positionMs = 6_000L,
            durationMs = 10_000L,
            isPlaying = true,
            player = player,
        )
        assertEquals(AutoplayManager.State.PRELOADING, manager.state)
        verify(player).removeMediaItem(2)
        verify(preloadManager, never()).remove(mockMediaItem)

        // Stage again and transition gaplessly
        `when`(player.mediaItemCount).thenReturn(2)
        clearInvocations(player)
        manager.onProgress(
            positionMs = 9_000L,
            durationMs = 10_000L,
            isPlaying = true,
            player = player,
        )
        assertEquals(AutoplayManager.State.STAGED, manager.state)
        verify(player).addMediaItem(2, mockMediaItem)

        manager.onStagedItemTransitioned(player)
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
        assertFalse(manager.isStagedItem(2))
        assertNull(manager.pendingSource)
        assertEquals(1, promoted.size)
        assertEquals("rec", promoted[0].first.id)
        assertTrue(promoted[0].third)
    }

    @Test
    fun manualNextAndQueueEnded_promoteImmediatelyWhenPreloading_orSeekWhenStaged() {
        val req1 = requestAutoplay()
        manager.setAutoplayTrack(req1, track("rec1"), player)
        assertTrue(manager.onManualNext(player))
        assertEquals(1, promoted.size)
        assertFalse(promoted[0].third)
        verify(player).seekToDefaultPosition(2)
        verify(player).prepare()
        verify(player).play()

        // Queue ended fallback while preloading
        val req2 = requestAutoplay()
        manager.setAutoplayTrack(req2, track("rec2"), player)
        clearInvocations(player)
        assertTrue(manager.onQueueEndedFallback(player))
        assertEquals(2, promoted.size)
        assertEquals("rec2", promoted[1].first.id)
        assertFalse(promoted[1].third)

        // Staged item with manual next seeks directly without prepare() and respects playWhenReady
        val req3 = requestAutoplay()
        manager.setAutoplayTrack(req3, track("rec3"), player)
        manager.onProgress(
            positionMs = 9_000L,
            durationMs = 10_000L,
            isPlaying = true,
            player = player,
        )
        `when`(player.mediaItemCount).thenReturn(3)
        `when`(player.playWhenReady).thenReturn(true)
        clearInvocations(player)
        assertTrue(manager.onManualNext(player))
        verify(player).seekToDefaultPosition(2)
        verify(player, never()).prepare()
        verify(player).play()

        // When paused (playWhenReady == false), manual next seeks without calling play()
        `when`(player.playWhenReady).thenReturn(false)
        clearInvocations(player)
        assertTrue(manager.onManualNext(player))
        verify(player).seekToDefaultPosition(2)
        verify(player, never()).play()
    }

    @Test
    fun cancelWhenStaged_rollsBackRemovesPreloadAndResetsState() {
        createMediaItemOverride = { mockMediaItem }
        val reqId = requestAutoplay()
        manager.setAutoplayTrack(reqId, track("rec"), player)
        manager.onProgress(
            positionMs = 9_000L,
            durationMs = 10_000L,
            isPlaying = true,
            player = player,
        )
        `when`(player.mediaItemCount).thenReturn(3)

        manager.cancel(player)
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
        assertFalse(manager.isStagedItem(2))
        assertNull(manager.pendingSource)
        verify(player).removeMediaItem(2)
        verify(preloadManager).remove(mockMediaItem)
        verify(player, never()).play()
    }

    @Test
    fun switchingAwayFromAutoplay_cancelsActiveRequest() {
        requestAutoplay()
        assertEquals(AutoplayManager.State.REQUESTED, manager.state)

        manager.onTrackOrOrderChanged(player, 1, track("last"), true, LoopMode.NONE)
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
    }

    @Test
    fun progressGuardsAndTransitionNoOp_behaveSafely() {
        assertFalse(manager.isStagedItem(-1))
        assertFalse(manager.isStagedItem(0))

        // Transition when nothing is staged is a safe no-op
        manager.onStagedItemTransitioned(player)
        assertTrue(promoted.isEmpty())

        val reqId = requestAutoplay()
        manager.setAutoplayTrack(reqId, track("rec"), player)

        // Not playing or non-positive duration must not stage
        manager.onProgress(
            positionMs = 9_500L,
            durationMs = 10_000L,
            isPlaying = false,
            player = player,
        )
        assertEquals(AutoplayManager.State.PRELOADING, manager.state)

        manager.onProgress(positionMs = 9_500L, durationMs = 0L, isPlaying = true, player = player)
        assertEquals(AutoplayManager.State.PRELOADING, manager.state)
    }

    @Test
    fun emitsAutoplayTrackChanged_onPreloadAndClear_withoutStagedOrWaitingNoise() {
        fun trackEvents() = emittedEvents.filterIsInstance<TrackPlayerEvent.AutoplayTrackChanged>()

        // Cancel when inactive emits nothing
        manager.cancel(player)
        assertTrue(trackEvents().isEmpty())

        val req1 = requestAutoplay()
        // Invalid media item emits nothing
        createMediaItemOverride = { null }
        manager.setAutoplayTrack(req1, track("bad"), player)
        assertTrue(trackEvents().isEmpty())

        // Valid preload emits track; staging/rollback does not re-emit; cancel emits null
        createMediaItemOverride = { mockMediaItem }
        manager.bumpQueueVersion()
        val req2 = requestAutoplay()
        val rec = track("rec")
        manager.setAutoplayTrack(req2, rec, player)
        assertEquals(1, trackEvents().size)
        assertEquals("rec", trackEvents()[0].track?.id)

        manager.onProgress(9_000L, 10_000L, true, player)
        manager.onProgress(5_000L, 10_000L, true, player)
        assertEquals(1, trackEvents().size)

        manager.cancel(player)
        assertEquals(2, trackEvents().size)
        assertNull(trackEvents()[1].track)

        // Waiting-for-next immediate promotion must not flash the track
        manager.bumpQueueVersion()
        val req3 = requestAutoplay()
        manager.onManualNext(player)
        manager.setAutoplayTrack(req3, track("instant"), player)
        assertEquals(2, trackEvents().size)
        assertEquals("instant", promoted.last().first.id)
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)

        // Staged transition emits null before promoting
        manager.bumpQueueVersion()
        val req4 = requestAutoplay()
        manager.setAutoplayTrack(req4, track("staged-rec"), player)
        manager.onProgress(9_000L, 10_000L, true, player)
        manager.onStagedItemTransitioned(player)
        assertEquals(4, trackEvents().size)
        assertEquals("staged-rec", trackEvents()[2].track?.id)
        assertNull(trackEvents()[3].track)
    }

    @Test
    fun queueEndedWhileRequested_entersWaitingForNextAndRecordsWait() {
        val req = requestAutoplay()
        assertEquals(AutoplayManager.State.REQUESTED, manager.state)
        clearInvocations(player)
        assertTrue(manager.onQueueEndedFallback(player))
        verify(player, never()).pause()
        assertEquals(AutoplayManager.State.WAITING_FOR_NEXT, manager.state)
        assertEquals(1, bufferingWaitCount)
        assertEquals(AutoplayManager.NEXT_WAIT_TIMEOUT_MS, lastScheduledDelayMs)

        manager.setAutoplayTrack(req, null, player)
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
        assertEquals(1, waitEndedWithoutTrackCount)
        assertEquals(1, waitCancelledCount)
    }

    @Test
    fun waitTimeout_endsPlayback_andPreloadedMediaSourceUsesAddMediaSource_andStartPromotedCallback() {
        val req = requestAutoplay()
        assertTrue(manager.onManualNext(player))
        verify(player).pause()
        assertEquals(AutoplayManager.NEXT_WAIT_TIMEOUT_MS, lastScheduledDelayMs)
        scheduledWaitAction?.invoke()
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
        assertEquals(1, waitEndedWithoutTrackCount)
        // Late response after timeout is ignored
        manager.setAutoplayTrack(req, track("too-late"), player)
        assertTrue(promoted.isEmpty())

        // Preloaded MediaSource path uses player.addMediaSource and onStartPromotedTrack callback
        val mockSource = mock(MediaSource::class.java)
        `when`(preloadManager.getMediaSource(mockMediaItem)).thenReturn(mockSource)
        createMediaItemOverride = { mockMediaItem }
        useStartPromotedCallback = true
        val req2 = requestAutoplay()
        manager.setAutoplayTrack(req2, track("prepared"), player)
        assertTrue(manager.onManualNext(player))
        verify(player).addMediaSource(2, mockSource)
        assertEquals(1, startPromotedCalls.size)
        assertEquals(2, startPromotedCalls[0].first)

        // release() clears preload and calls preloadManager.release()
        manager.release()
        verify(preloadManager).release()
    }

    @Test
    fun setAutoplayTrack_whileEndedAndPlayWhenReady_promotesImmediately() {
        `when`(player.playbackState).thenReturn(ExoPlayer.STATE_ENDED)
        `when`(player.playWhenReady).thenReturn(true)
        val req = requestAutoplay()
        manager.setAutoplayTrack(req, track("auto-now"), player)
        assertEquals(AutoplayManager.State.INACTIVE, manager.state)
        assertEquals(1, promoted.size)
        assertEquals("auto-now", promoted[0].first.id)
    }
}
