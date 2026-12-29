package expo.modules.trackplayer.utils

import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import expo.modules.trackplayer.models.AudioSource

@UnstableApi
class TrackMediaSourceFactory(
    context: Context,
    baseDataSourceFactory: DataSource.Factory,
) : MediaSource.Factory {

    private val delegateFactory =
        DefaultMediaSourceFactory(context)
            .setDataSourceFactory(HeaderInjectingDataSourceFactory(baseDataSourceFactory))

    override fun createMediaSource(mediaItem: MediaItem): MediaSource {
        val source = mediaItem.localConfiguration?.tag as? AudioSource
        val uriKey = mediaItem.localConfiguration?.uri?.toString()
        if (uriKey != null && source != null) {
            MediaHeaders.set(uriKey, source.headers)
        }
        return delegateFactory.createMediaSource(mediaItem)
    }

    override fun getSupportedTypes(): IntArray = delegateFactory.supportedTypes

    override fun setDrmSessionManagerProvider(
        drmSessionManagerProvider: DrmSessionManagerProvider
    ): MediaSource.Factory {
        delegateFactory.setDrmSessionManagerProvider(drmSessionManagerProvider)
        return this
    }

    override fun setLoadErrorHandlingPolicy(
        loadErrorHandlingPolicy: LoadErrorHandlingPolicy
    ): MediaSource.Factory {
        delegateFactory.setLoadErrorHandlingPolicy(loadErrorHandlingPolicy)
        return this
    }
}
