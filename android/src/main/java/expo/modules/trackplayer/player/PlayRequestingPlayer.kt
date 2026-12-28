package expo.modules.trackplayer.player

import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi

/**
 * Intercepts play intents from external MediaControllers (notification, Bluetooth, Android Auto)
 * so playback always routes through the player's central handler.
 */
@UnstableApi
internal class PlayRequestingPlayer(
    player: Player,
    private val onPlay: () -> Unit,
) : ForwardingPlayer(player) {
    override fun play() {
        onPlay()
    }

    override fun setPlayWhenReady(playWhenReady: Boolean) {
        if (playWhenReady) {
            onPlay()
        } else {
            super.setPlayWhenReady(false)
        }
    }
}
