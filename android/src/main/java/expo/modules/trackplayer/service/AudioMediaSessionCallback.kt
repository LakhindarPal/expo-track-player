package expo.modules.trackplayer.service

import android.os.Bundle
import androidx.annotation.OptIn
import androidx.core.net.toUri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import expo.modules.trackplayer.managers.BrowseTreeRepository
import expo.modules.trackplayer.models.BrowseNodeRecord
import expo.modules.trackplayer.models.RemoteCommandType

@OptIn(UnstableApi::class)
internal class AudioMediaSessionCallback(private val service: TrackPlayerService) :
    MediaLibraryService.MediaLibrarySession.Callback {

    private fun BrowseNodeRecord.toMediaItem(): MediaItem {
        val isBrowsable = !this.children.isNullOrEmpty()
        val isPlayable = this.track != null

        val metadata =
            MediaMetadata.Builder()
                .setTitle(this.title)
                .setSubtitle(this.subtitle)
                .setArtworkUri(this.artwork?.takeIf { it.isNotBlank() }?.toUri())
                .setIsBrowsable(isBrowsable)
                .setIsPlayable(isPlayable)
                .setMediaType(
                    if (isBrowsable) MediaMetadata.MEDIA_TYPE_FOLDER_MIXED
                    else MediaMetadata.MEDIA_TYPE_MUSIC
                )
                .build()

        return MediaItem.Builder().setMediaId(this.id).setMediaMetadata(metadata).build()
    }

    override fun onGetLibraryRoot(
        session: MediaLibraryService.MediaLibrarySession,
        browser: MediaSession.ControllerInfo,
        params: LibraryParams?,
    ): ListenableFuture<LibraryResult<MediaItem>> {
        val root =
            BrowseTreeRepository.getNode(BrowseTreeRepository.ROOT_ID)?.toMediaItem()
                ?: return Futures.immediateFuture(
                    LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
                )
        return Futures.immediateFuture(LibraryResult.ofItem(root, null))
    }

    override fun onGetChildren(
        session: MediaLibraryService.MediaLibrarySession,
        browser: MediaSession.ControllerInfo,
        parentId: String,
        page: Int,
        pageSize: Int,
        params: LibraryParams?,
    ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
        val children = BrowseTreeRepository.getChildren(parentId).map { it.toMediaItem() }
        val paged =
            if (pageSize > 0 && page >= 0) {
                val sizeLong = children.size.toLong()
                val fromIndex = (page.toLong() * pageSize.toLong()).coerceIn(0L, sizeLong).toInt()
                val toIndex =
                    ((page.toLong() + 1L) * pageSize.toLong()).coerceIn(0L, sizeLong).toInt()
                children.subList(fromIndex, toIndex)
            } else {
                children
            }
        return Futures.immediateFuture(LibraryResult.ofItemList(paged, null))
    }

    override fun onGetItem(
        session: MediaLibraryService.MediaLibrarySession,
        browser: MediaSession.ControllerInfo,
        mediaId: String,
    ): ListenableFuture<LibraryResult<MediaItem>> {
        val node =
            BrowseTreeRepository.getNode(mediaId)
                ?: return Futures.immediateFuture(
                    LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
                )
        return Futures.immediateFuture(LibraryResult.ofItem(node.toMediaItem(), null))
    }

    override fun onSetMediaItems(
        mediaSession: MediaSession,
        controller: MediaSession.ControllerInfo,
        mediaItems: MutableList<MediaItem>,
        startIndex: Int,
        startPositionMs: Long,
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
        if (mediaItems.size == 1 && mediaItems[0].localConfiguration == null) {
            val prepared = service.prepareBrowseItems(mediaItems[0].mediaId)
            if (prepared != null) {
                return Futures.immediateFuture(
                    MediaSession.MediaItemsWithStartPosition(
                        prepared.first,
                        prepared.second,
                        C.TIME_UNSET,
                    )
                )
            }
        }
        return super.onSetMediaItems(
            mediaSession,
            controller,
            mediaItems,
            startIndex,
            startPositionMs,
        )
    }

    override fun onConnect(
        session: MediaSession,
        controller: MediaSession.ControllerInfo,
    ): MediaSession.ConnectionResult {
        val isTrustedCaller =
            session.isMediaNotificationController(controller) ||
                session.isAutoCompanionController(controller) ||
                session.isAutomotiveController(controller) ||
                controller.packageName == service.packageName ||
                controller.isTrusted

        if (!isTrustedCaller) {
            return MediaSession.ConnectionResult.reject()
        }

        val availablePlayerCommands =
            service.buildAvailablePlayerCommands(
                MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS
            )
        val availableSessionCommands =
            service.buildAvailableSessionCommands(
                MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS
            )

        return MediaSession.ConnectionResult.AcceptedResultBuilder(session, controller)
            .setAvailablePlayerCommands(availablePlayerCommands)
            .setAvailableSessionCommands(availableSessionCommands)
            .build()
    }

    override fun onCustomCommand(
        session: MediaSession,
        controller: MediaSession.ControllerInfo,
        customCommand: SessionCommand,
        args: Bundle,
    ): ListenableFuture<SessionResult> {
        if (
            customCommand.customAction == TrackPlayerService.ACTION_TOGGLE_FAVORITE &&
                service.supportsCapability(RemoteCommandType.FAVORITE)
        ) {
            service.toggleFavoriteFromRemote()
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }
        return super.onCustomCommand(session, controller, customCommand, args)
    }
}
