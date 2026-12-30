package expo.modules.trackplayer.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaStyleNotificationHelper
import expo.modules.trackplayer.models.Metadata
import expo.modules.trackplayer.models.RemoteCommandType
import expo.modules.trackplayer.service.TrackPlayerService.Companion.ACTION_NEXT_TRACK
import expo.modules.trackplayer.service.TrackPlayerService.Companion.ACTION_PAUSE
import expo.modules.trackplayer.service.TrackPlayerService.Companion.ACTION_PLAY
import expo.modules.trackplayer.service.TrackPlayerService.Companion.ACTION_PREVIOUS_TRACK
import expo.modules.trackplayer.service.TrackPlayerService.Companion.ACTION_SEEK_BACKWARD
import expo.modules.trackplayer.service.TrackPlayerService.Companion.ACTION_SEEK_FORWARD
import expo.modules.trackplayer.service.TrackPlayerService.Companion.CHANNEL_ID
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

@OptIn(UnstableApi::class)
internal class MediaNotificationProvider(private val service: TrackPlayerService) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var currentArtworkUrl: String? = null
    private var currentArtwork: Bitmap? = null
    private var artworkLoadJob: Job? = null

    val notificationId: Int
        get() = service.currentPlayable?.hashCode() ?: CHANNEL_ID.hashCode()

    fun createNotificationChannelIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val notificationManager =
                service.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (notificationManager.getNotificationChannel(CHANNEL_ID) == null) {
                notificationManager.createNotificationChannel(
                    NotificationChannel(
                        CHANNEL_ID,
                        "Playback Controls",
                        NotificationManager.IMPORTANCE_LOW,
                    )
                )
            }
        }
    }

    fun buildPlaceholderNotification(): Notification =
        NotificationCompat.Builder(service, CHANNEL_ID)
            .setSmallIcon(androidx.media3.session.R.drawable.media3_icon_circular_play)
            .setContentTitle("\u200E")
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setSilent(true)
            .setShowWhen(false)
            .build()

    fun ensureForegroundNotification() {
        val notification = buildNotification() ?: buildPlaceholderNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                service.startForeground(
                    notificationId,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
                )
            } else {
                service.startForeground(notificationId, notification)
            }
        } catch (e: Exception) {
            service.appContext
                ?.jsLogger
                ?.error(
                    "[expo-track-player] Failed to promote TrackPlayerService to foreground",
                    e,
                )
        }
    }

    private fun buildContentIntent(): PendingIntent? {
        val appIntent =
            service.packageManager.getLaunchIntentForPackage(service.packageName) ?: return null
        return PendingIntent.getActivity(
            service,
            0,
            appIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun buildActionPendingIntent(action: String): PendingIntent {
        val intent = Intent(service, TrackPlayerService::class.java).setAction(action)
        return PendingIntent.getService(
            service,
            action.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun buildNotification(): Notification? {
        val session = service.mediaSession ?: return null

        val builder =
            NotificationCompat.Builder(service, CHANNEL_ID)
                .setSmallIcon(androidx.media3.session.R.drawable.media3_icon_circular_play)
                .setContentTitle(service.currentMetadata?.title ?: "\u200E")
                .setContentText(service.currentMetadata?.artist)
                .setSubText(service.currentMetadata?.album)
                .setLargeIcon(currentArtwork)
                .setContentIntent(buildContentIntent())
                .setAutoCancel(false)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)

        val style = MediaStyleNotificationHelper.MediaStyle(session)

        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.S_V2) {
            val compactViewIndices = mutableListOf<Int>()
            var currentIndex = 0
            val caps = service.currentOptions?.capabilities.orEmpty()

            if (
                caps.contains(RemoteCommandType.PREVIOUS) &&
                    service.currentPlayable?.supportsPreviousTrack == true
            ) {
                builder.addAction(
                    NotificationCompat.Action(
                        androidx.media3.session.R.drawable.media3_icon_previous,
                        "Previous Track",
                        buildActionPendingIntent(ACTION_PREVIOUS_TRACK),
                    )
                )
                compactViewIndices.add(currentIndex++)
            } else if (caps.contains(RemoteCommandType.JUMP_BACKWARD)) {
                builder.addAction(
                    NotificationCompat.Action(
                        androidx.media3.session.R.drawable.media3_icon_skip_back,
                        "Seek Backward",
                        buildActionPendingIntent(ACTION_SEEK_BACKWARD),
                    )
                )
                compactViewIndices.add(currentIndex++)
            }

            builder.addAction(
                NotificationCompat.Action(
                    if (session.player.isPlaying) {
                        androidx.media3.session.R.drawable.media3_icon_pause
                    } else {
                        androidx.media3.session.R.drawable.media3_icon_play
                    },
                    if (session.player.isPlaying) "Pause" else "Play",
                    buildActionPendingIntent(
                        if (session.player.isPlaying) ACTION_PAUSE else ACTION_PLAY
                    ),
                )
            )
            compactViewIndices.add(currentIndex++)

            if (
                caps.contains(RemoteCommandType.NEXT) &&
                    service.currentPlayable?.supportsNextTrack == true
            ) {
                builder.addAction(
                    NotificationCompat.Action(
                        androidx.media3.session.R.drawable.media3_icon_next,
                        "Next Track",
                        buildActionPendingIntent(ACTION_NEXT_TRACK),
                    )
                )
                compactViewIndices.add(currentIndex)
            } else if (caps.contains(RemoteCommandType.JUMP_FORWARD)) {
                builder.addAction(
                    NotificationCompat.Action(
                        androidx.media3.session.R.drawable.media3_icon_skip_forward,
                        "Seek Forward",
                        buildActionPendingIntent(ACTION_SEEK_FORWARD),
                    )
                )
                compactViewIndices.add(currentIndex)
            }

            style.setShowActionsInCompactView(*compactViewIndices.toIntArray())
        }

        builder.setStyle(style)
        return builder.build()
    }

    fun postOrStartForegroundNotification(startInForeground: Boolean) {
        if (startInForeground) {
            postOrStartForegroundNotificationNow(startInForeground = true)
            return
        }
        service.appContext?.let {
            it.mainQueue.launch { postOrStartForegroundNotificationNow(startInForeground = false) }
        } ?: postOrStartForegroundNotificationNow(startInForeground = false)
    }

    private fun postOrStartForegroundNotificationNow(startInForeground: Boolean) {
        val notificationManager =
            service.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notification = buildNotification() ?: return

        if (startInForeground) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    service.startForeground(
                        notificationId,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
                    )
                } else {
                    service.startForeground(notificationId, notification)
                }
            } catch (e: Exception) {
                service.appContext
                    ?.jsLogger
                    ?.error(
                        "[expo-track-player] Failed to start TrackPlayerService in foreground",
                        e,
                    )
            }
        } else {
            notificationManager.notify(notificationId, notification)
        }
    }

    private fun loadArtworkFromUrl(urlString: String, callback: (Bitmap?) -> Unit) {
        if (urlString == currentArtworkUrl) return
        currentArtworkUrl = urlString
        artworkLoadJob?.cancel()

        artworkLoadJob = scope.launch {
            var connection: HttpURLConnection? = null
            try {
                val url = URL(urlString)
                connection =
                    (url.openConnection() as? HttpURLConnection)?.apply {
                        connectTimeout = 8_000
                        readTimeout = 8_000
                        instanceFollowRedirects = true
                    }
                val bytes = (connection?.inputStream ?: url.openStream()).use { it.readBytes() }
                if (!isActive) return@launch
                val bitmap = decodeDownsampledBitmap(bytes, MAX_ARTWORK_PX)
                if (isActive) {
                    callback(bitmap)
                }
            } catch (_: Exception) {
                if (isActive) {
                    callback(null)
                }
            } finally {
                connection?.disconnect()
            }
        }
    }

    private fun decodeDownsampledBitmap(bytes: ByteArray, maxSizePx: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sampleSize = 1
        while (
            bounds.outWidth / sampleSize > maxSizePx || bounds.outHeight / sampleSize > maxSizePx
        ) {
            sampleSize *= 2
        }
        val decodeOptions = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOptions)
    }

    fun updateArtwork(metadata: Metadata?, postUpdate: Boolean = true) {
        val artwork = metadata?.artwork
        if (artwork.isNullOrBlank()) {
            clearArtwork()
            if (postUpdate) {
                postOrStartForegroundNotification(startInForeground = false)
            }
            return
        }

        loadArtworkFromUrl(artwork) { bitmap ->
            currentArtwork = bitmap
            postOrStartForegroundNotification(startInForeground = false)
        }
    }

    fun clearArtwork() {
        artworkLoadJob?.cancel()
        artworkLoadJob = null
        currentArtworkUrl = null
        currentArtwork = null
    }

    fun hideNotification() {
        val notificationManager =
            service.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        notificationManager.cancel(notificationId)
    }

    fun release() {
        clearArtwork()
        scope.cancel()
    }

    companion object {
        private const val MAX_ARTWORK_PX = 512
    }
}
