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

    @Test
    fun extraHeadersOverrideExisting_emptyHeadersPassThrough_andForwardsDataSourceMethods() {
        val delegate = mock(HttpDataSource::class.java)
        val listener = mock(androidx.media3.datasource.TransferListener::class.java)
        val uri = mock(Uri::class.java)
        val buf = ByteArray(4)
        `when`(delegate.open(org.mockito.ArgumentMatchers.any(DataSpec::class.java)))
            .thenReturn(42L)
        `when`(delegate.read(buf, 0, 4)).thenReturn(4)
        `when`(delegate.uri).thenReturn(uri)

        val overriding =
            HeaderInjectingDataSourceFactory(
                    DataSource.Factory { delegate },
                    mapOf("Authorization" to "Bearer new"),
                )
                .createDataSource()
        val spec =
            DataSpec.Builder()
                .setUri(uri)
                .setHttpRequestHeaders(mapOf("Authorization" to "Bearer old"))
                .build()
        assertEquals(42L, overriding.open(spec))
        val captor = ArgumentCaptor.forClass(DataSpec::class.java)
        verify(delegate).open(captor.capture())
        assertEquals(mapOf("Authorization" to "Bearer new"), captor.value.httpRequestHeaders)

        overriding.addTransferListener(listener)
        verify(delegate).addTransferListener(listener)
        assertEquals(4, overriding.read(buf, 0, 4))
        assertEquals(uri, overriding.uri)
        overriding.close()
        verify(delegate).close()

        // Empty extra headers forwards original DataSpec instance unmodified
        org.mockito.Mockito.clearInvocations(delegate)
        val passThrough =
            HeaderInjectingDataSourceFactory(DataSource.Factory { delegate }, emptyMap())
                .createDataSource()
        passThrough.open(spec)
        val passthroughCaptor = ArgumentCaptor.forClass(DataSpec::class.java)
        verify(delegate).open(passthroughCaptor.capture())
        org.junit.Assert.assertSame(spec, passthroughCaptor.value)
    }
}
