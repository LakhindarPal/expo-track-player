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
internal class TrackMediaSourceFactory(
    private val context: Context,
    private val baseDataSourceFactory: DataSource.Factory,
) : MediaSource.Factory {

    private var drmSessionManagerProvider: DrmSessionManagerProvider? = null
    private var loadErrorHandlingPolicy: LoadErrorHandlingPolicy? = null
    private val supportedContentTypes: IntArray by lazy {
        DefaultMediaSourceFactory(context).supportedTypes
    }

    override fun createMediaSource(mediaItem: MediaItem): MediaSource {
        val headers = (mediaItem.localConfiguration?.tag as? AudioSource)?.headers
        val dataSourceFactory =
            if (!headers.isNullOrEmpty()) {
                HeaderInjectingDataSourceFactory(baseDataSourceFactory, headers)
            } else {
                baseDataSourceFactory
            }
        val factory = DefaultMediaSourceFactory(context).setDataSourceFactory(dataSourceFactory)
        drmSessionManagerProvider?.let(factory::setDrmSessionManagerProvider)
        loadErrorHandlingPolicy?.let(factory::setLoadErrorHandlingPolicy)
        return factory.createMediaSource(mediaItem)
    }

    override fun getSupportedTypes(): IntArray = supportedContentTypes

    override fun setDrmSessionManagerProvider(
        drmSessionManagerProvider: DrmSessionManagerProvider
    ): MediaSource.Factory {
        this.drmSessionManagerProvider = drmSessionManagerProvider
        return this
    }

    override fun setLoadErrorHandlingPolicy(
        loadErrorHandlingPolicy: LoadErrorHandlingPolicy
    ): MediaSource.Factory {
        this.loadErrorHandlingPolicy = loadErrorHandlingPolicy
        return this
    }
}
