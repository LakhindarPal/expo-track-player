package expo.modules.trackplayer.utils

import android.net.Uri
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import java.util.concurrent.ConcurrentHashMap

internal object MediaHeaders {
    private val headersByUri = ConcurrentHashMap<String, Map<String, String>>()

    fun set(uri: String, headers: Map<String, String>?) {
        if (headers.isNullOrEmpty()) {
            headersByUri.remove(uri)
        } else {
            headersByUri[uri] = headers
        }
    }

    fun get(uri: String?): Map<String, String>? = uri?.let { headersByUri[it] }

    fun remove(uri: String?) {
        uri?.let { headersByUri.remove(it) }
    }

    fun clear() {
        headersByUri.clear()
    }
}

/**
 * Wraps an HTTP/DataSource factory and injects per-URI request headers registered in
 * [MediaHeaders].
 *
 * Uses explicit member forwarding instead of Kotlin `by` delegation so Java interface default
 * methods like [DataSource.getResponseHeaders] are preserved (required for ICY `icy-metaint`).
 */
@UnstableApi
internal class HeaderInjectingDataSourceFactory(private val upstreamFactory: DataSource.Factory) :
    DataSource.Factory {

    override fun createDataSource(): DataSource {
        return HeaderInjectingDataSource(upstreamFactory.createDataSource())
    }

    private class HeaderInjectingDataSource(private val delegate: DataSource) : DataSource {

        override fun addTransferListener(transferListener: TransferListener) {
            delegate.addTransferListener(transferListener)
        }

        override fun open(dataSpec: DataSpec): Long {
            val uriString = dataSpec.uri.toString()
            val extraHeaders = MediaHeaders.get(uriString)
            val resolvedSpec =
                if (!extraHeaders.isNullOrEmpty()) {
                    val merged = LinkedHashMap<String, String>(dataSpec.httpRequestHeaders)
                    merged.putAll(extraHeaders)
                    if (delegate is HttpDataSource) {
                        extraHeaders.forEach { (key, value) ->
                            delegate.setRequestProperty(key, value)
                        }
                    }
                    dataSpec.buildUpon().setHttpRequestHeaders(merged).build()
                } else {
                    dataSpec
                }
            return delegate.open(resolvedSpec)
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            return delegate.read(buffer, offset, length)
        }

        override fun getUri(): Uri? = delegate.uri

        override fun getResponseHeaders(): Map<String, List<String>> = delegate.responseHeaders

        override fun close() {
            delegate.close()
        }
    }
}
