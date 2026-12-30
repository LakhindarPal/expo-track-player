package expo.modules.trackplayer.utils

import android.net.Uri
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import org.junit.Assert.assertEquals
import org.junit.Test
import org.mockito.ArgumentCaptor
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`

@UnstableApi
class HeaderInjectingDataSourceFactoryTest {

    @Test
    fun injectsIsolatedImmutableHeadersForSameUri() {
        val delegateA = mock(HttpDataSource::class.java)
        val delegateB = mock(HttpDataSource::class.java)
        val upstreamA = DataSource.Factory { delegateA }
        val upstreamB = DataSource.Factory { delegateB }

        val mutableHeadersA = mutableMapOf("Authorization" to "Bearer token-a")
        val factoryA = HeaderInjectingDataSourceFactory(upstreamA, mutableHeadersA)
        val factoryB =
            HeaderInjectingDataSourceFactory(upstreamB, mapOf("Authorization" to "Bearer token-b"))

        // Mutating caller map after construction must not affect injected headers
        mutableHeadersA["Authorization"] = "Bearer mutated"

        val sharedUri = mock(Uri::class.java)
        val spec =
            DataSpec.Builder()
                .setUri(sharedUri)
                .setHttpRequestHeaders(mapOf("X-Existing" to "1"))
                .build()

        factoryA.createDataSource().open(spec)
        factoryB.createDataSource().open(spec)

        val captorA = ArgumentCaptor.forClass(DataSpec::class.java)
        val captorB = ArgumentCaptor.forClass(DataSpec::class.java)
        verify(delegateA).open(captorA.capture())
        verify(delegateB).open(captorB.capture())

        assertEquals(
            mapOf("X-Existing" to "1", "Authorization" to "Bearer token-a"),
            captorA.value.httpRequestHeaders,
        )
        assertEquals(
            mapOf("X-Existing" to "1", "Authorization" to "Bearer token-b"),
            captorB.value.httpRequestHeaders,
        )
        verify(delegateA).setRequestProperty("Authorization", "Bearer token-a")
        verify(delegateB).setRequestProperty("Authorization", "Bearer token-b")
    }

    @Test
    fun forwardsResponseHeadersForIcyMetadata() {
        val delegate = mock(DataSource::class.java)
        val expected = mapOf("icy-metaint" to listOf("16000"))
        `when`(delegate.responseHeaders).thenReturn(expected)

        val dataSource =
            HeaderInjectingDataSourceFactory(
                    upstreamFactory = DataSource.Factory { delegate },
                    extraHeaders = mapOf("Icy-MetaData" to "1"),
                )
                .createDataSource()

        assertEquals(expected, dataSource.responseHeaders)
    }
}
