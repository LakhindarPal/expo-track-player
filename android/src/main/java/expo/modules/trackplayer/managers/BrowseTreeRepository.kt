package expo.modules.trackplayer.managers

import expo.modules.trackplayer.models.AudioSource
import expo.modules.trackplayer.models.BrowseNodeRecord
import java.util.concurrent.CopyOnWriteArrayList

internal object BrowseTreeRepository {
    const val ROOT_ID = "root"

    private val lock = Any()
    private var rootNodes: List<BrowseNodeRecord> = emptyList()
    private val nodeById = HashMap<String, BrowseNodeRecord>()
    private val parentById = HashMap<String, String>()
    private val listeners = CopyOnWriteArrayList<() -> Unit>()

    fun addChangeListener(listener: () -> Unit) {
        listeners.addIfAbsent(listener)
    }

    fun removeChangeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    fun setTree(nodes: List<BrowseNodeRecord>) {
        synchronized(lock) {
            rootNodes = nodes
            nodeById.clear()
            parentById.clear()
            indexNodes(ROOT_ID, nodes)
        }
        listeners.forEach { it() }
    }

    fun clear() {
        val hadNodes =
            synchronized(lock) {
                val nonEmpty = rootNodes.isNotEmpty() || nodeById.isNotEmpty()
                rootNodes = emptyList()
                nodeById.clear()
                parentById.clear()
                nonEmpty
            }
        if (hadNodes) {
            listeners.forEach { it() }
        }
    }

    fun resetForTesting() {
        synchronized(lock) {
            rootNodes = emptyList()
            nodeById.clear()
            parentById.clear()
        }
        listeners.clear()
    }

    fun getNode(id: String): BrowseNodeRecord? =
        synchronized(lock) {
            if (id == ROOT_ID) {
                BrowseNodeRecord(id = ROOT_ID, title = "Root", children = rootNodes)
            } else {
                nodeById[id]
            }
        }

    fun getChildren(parentId: String): List<BrowseNodeRecord> =
        synchronized(lock) {
            if (parentId == ROOT_ID) {
                rootNodes
            } else {
                nodeById[parentId]?.children.orEmpty()
            }
        }

    /**
     * Given a playable leaf node ID, returns all playable sibling tracks and the selected index.
     */
    fun findPlayableSiblings(mediaId: String): Pair<List<AudioSource>, Int>? =
        synchronized(lock) {
            val parentId = parentById[mediaId] ?: return null
            val siblings =
                if (parentId == ROOT_ID) rootNodes else nodeById[parentId]?.children.orEmpty()
            val playable = siblings.mapNotNull { node ->
                node.track?.let { node.id to it }
            }
            val selectedIndex = playable.indexOfFirst { it.first == mediaId }
            if (selectedIndex < 0) return null
            return playable.map { it.second } to selectedIndex
        }

    private fun indexNodes(parentId: String, nodes: List<BrowseNodeRecord>) {
        for (node in nodes) {
            if (node.id.isNotEmpty()) {
                nodeById[node.id] = node
                parentById[node.id] = parentId
                node.children?.let { children ->
                    indexNodes(node.id, children)
                }
            }
        }
    }
}
