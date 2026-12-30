package expo.modules.trackplayer.service

import android.net.Uri
import android.os.Bundle
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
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
                .setArtworkUri(this.artwork?.let(Uri::parse))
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
                val fromIndex = (page * pageSize).coerceIn(0, children.size)
                val toIndex = ((page + 1) * pageSize).coerceIn(0, children.size)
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
            val mediaId = mediaItems[0].mediaId
            if (service.playBrowseSiblings(mediaId)) {
                return Futures.immediateFuture(
                    MediaSession.MediaItemsWithStartPosition(emptyList(), 0, 0L)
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
        return try {
            val availablePlayerCommands =
                MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
                    .add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
                    .add(Player.COMMAND_SEEK_FORWARD)
                    .add(Player.COMMAND_SEEK_BACK)
                    .apply {
                        if (service.supportsPreviousTrack()) {
                            add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                            add(Player.COMMAND_SEEK_TO_PREVIOUS)
                        }
                        if (service.supportsNextTrack()) {
                            add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                            add(Player.COMMAND_SEEK_TO_NEXT)
                        }
                        if (service.supportsStop()) {
                            add(Player.COMMAND_STOP)
                        }
                    }
                    .build()

            val availableSessionCommands =
                MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
                    .add(SessionCommand(TrackPlayerService.ACTION_SEEK_BACKWARD, Bundle.EMPTY))
                    .add(SessionCommand(TrackPlayerService.ACTION_SEEK_FORWARD, Bundle.EMPTY))
                    .apply {
                        if (service.supportsPreviousTrack()) {
                            add(
                                SessionCommand(
                                    TrackPlayerService.ACTION_PREVIOUS_TRACK,
                                    Bundle.EMPTY,
                                )
                            )
                        }
                        if (service.supportsNextTrack()) {
                            add(SessionCommand(TrackPlayerService.ACTION_NEXT_TRACK, Bundle.EMPTY))
                        }
                        if (service.supportsStop()) {
                            add(SessionCommand(TrackPlayerService.ACTION_STOP, Bundle.EMPTY))
                        }
                    }
                    .build()

            MediaSession.ConnectionResult.AcceptedResultBuilder(session, controller)
                .setAvailablePlayerCommands(availablePlayerCommands)
                .setAvailableSessionCommands(availableSessionCommands)
                .build()
        } catch (_: Exception) {
            MediaSession.ConnectionResult.reject()
        }
    }

    override fun onCustomCommand(
        session: MediaSession,
        controller: MediaSession.ControllerInfo,
        command: SessionCommand,
        args: Bundle,
    ): ListenableFuture<SessionResult> {
        return when (command.customAction) {
            TrackPlayerService.ACTION_SEEK_FORWARD -> {
                service.seekForward()
                Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
            }

            TrackPlayerService.ACTION_SEEK_BACKWARD -> {
                service.seekBackward()
                Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
            }

            TrackPlayerService.ACTION_NEXT_TRACK -> {
                service.nextTrack()
                Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
            }

            TrackPlayerService.ACTION_PREVIOUS_TRACK -> {
                service.previousTrack()
                Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
            }

            TrackPlayerService.ACTION_STOP -> {
                service.stopPlayback()
                Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
            }

            else -> super.onCustomCommand(session, controller, command, args)
        }
    }
}
