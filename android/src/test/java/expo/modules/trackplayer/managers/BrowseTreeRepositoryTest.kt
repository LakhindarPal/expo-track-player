package expo.modules.trackplayer.managers

import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.BrowseNodeRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class BrowseTreeRepositoryTest {

    @Before
    fun setUp() {
        BrowseTreeRepository.setTree(emptyList())
    }

    @Test
    fun getNodeAndChildren_returnRootAndNestedNodes() {
        val trackA = AudioSource(id = "a", uri = "https://example.com/a.mp3", title = "A")
        val trackB = AudioSource(id = "b", uri = "https://example.com/b.mp3", title = "B")
        val folder =
            BrowseNodeRecord(
                id = "album-1",
                title = "Album 1",
                children =
                    listOf(
                        BrowseNodeRecord(id = "track-a", title = "Track A", track = trackA),
                        BrowseNodeRecord(id = "sub-folder", title = "Sub Folder"),
                        BrowseNodeRecord(id = "track-b", title = "Track B", track = trackB),
                    ),
            )
        BrowseTreeRepository.setTree(listOf(folder))

        val root = BrowseTreeRepository.getNode(BrowseTreeRepository.ROOT_ID)
        assertNotNull(root)
        assertEquals(1, root?.children?.size)
        assertEquals(1, BrowseTreeRepository.getChildren(BrowseTreeRepository.ROOT_ID).size)
        assertEquals("Album 1", BrowseTreeRepository.getNode("album-1")?.title)
        assertEquals(3, BrowseTreeRepository.getChildren("album-1").size)
        assertTrue(BrowseTreeRepository.getChildren("missing").isEmpty())
        assertNull(BrowseTreeRepository.getNode("missing"))
    }

    @Test
    fun findPlayableSiblings_filtersOutFoldersAndReturnsSelectedIndex() {
        val trackA = AudioSource(id = "a", uri = "https://example.com/a.mp3")
        val trackB = AudioSource(id = "b", uri = "https://example.com/b.mp3")
        val folder =
            BrowseNodeRecord(
                id = "album-1",
                title = "Album 1",
                children =
                    listOf(
                        BrowseNodeRecord(id = "track-a", title = "A", track = trackA),
                        BrowseNodeRecord(id = "non-playable", title = "Folder"),
                        BrowseNodeRecord(id = "track-b", title = "B", track = trackB),
                    ),
            )
        BrowseTreeRepository.setTree(listOf(folder))

        val result = BrowseTreeRepository.findPlayableSiblings("track-b")
        assertNotNull(result)
        assertEquals(listOf("a", "b"), result!!.first.map { it.id })
        assertEquals(1, result.second)

        assertNull(BrowseTreeRepository.findPlayableSiblings("non-playable"))
        assertNull(BrowseTreeRepository.findPlayableSiblings("unknown-id"))
    }

    @Test
    fun findPlayableSiblings_worksForRootLevelTracks() {
        val track1 = AudioSource(id = "1", uri = "https://example.com/1.mp3")
        val track2 = AudioSource(id = "2", uri = "https://example.com/2.mp3")
        BrowseTreeRepository.setTree(
            listOf(
                BrowseNodeRecord(id = "n1", title = "1", track = track1),
                BrowseNodeRecord(id = "n2", title = "2", track = track2),
            )
        )

        val result = BrowseTreeRepository.findPlayableSiblings("n1")
        assertNotNull(result)
        assertEquals(listOf("1", "2"), result!!.first.map { it.id })
        assertEquals(0, result.second)
    }

    @Test
    fun changeListener_notifiesOnSetTreeAndStopsAfterRemove() {
        var notifications = 0
        val listener: () -> Unit = { notifications++ }

        BrowseTreeRepository.addChangeListener(listener)
        BrowseTreeRepository.addChangeListener(listener) // deduplicated
        BrowseTreeRepository.setTree(emptyList())
        assertEquals(1, notifications)

        BrowseTreeRepository.removeChangeListener(listener)
        BrowseTreeRepository.setTree(emptyList())
        assertEquals(1, notifications)
    }

    @Test
    fun setTree_clearsStaleNodesFromPreviousTree() {
        val oldNode =
            BrowseNodeRecord(
                id = "old",
                title = "Old",
                track = AudioSource(id = "old", uri = "https://example.com/old.mp3"),
            )
        BrowseTreeRepository.setTree(listOf(oldNode))
        assertNotNull(BrowseTreeRepository.getNode("old"))

        BrowseTreeRepository.setTree(emptyList())
        assertNull(BrowseTreeRepository.getNode("old"))
        assertNull(BrowseTreeRepository.findPlayableSiblings("old"))
    }
}
