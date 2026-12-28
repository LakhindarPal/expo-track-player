package expo.modules.trackplayer.utils

import android.content.Context
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import expo.modules.trackplayer.player.PlayRequestingPlayer

@UnstableApi
fun buildBasicMediaSession(
    context: Context,
    player: Player,
    onPlay: (() -> Unit)? = null,
): MediaSession {
    val wrappedPlayer = if (onPlay != null) PlayRequestingPlayer(player, onPlay) else player
    return MediaSession.Builder(context, wrappedPlayer)
        .setId("ExpoTrackPlayerBasicSession_${player.hashCode()}")
        .build()
}
