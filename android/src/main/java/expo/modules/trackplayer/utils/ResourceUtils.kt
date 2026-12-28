package expo.modules.trackplayer.utils

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import java.io.File

object ResourceUtils {
    fun isRawResource(uri: Uri): Boolean =
        uri.scheme == null ||
                (uri.scheme == "file" && uri.path?.startsWith("/android_res/raw/") == true) ||
                uri.scheme == ContentResolver.SCHEME_ANDROID_RESOURCE

    fun getResourceName(
        uri: Uri,
        fallback: String,
    ): String =
        if (uri.scheme == null) {
            fallback
        } else {
            uri.path?.substringAfterLast("/")?.substringBeforeLast(".") ?: fallback
        }

    fun getRawResourceURI(context: Context, file: String): Uri {
        val resId = context.resources.getIdentifier(file, "raw", context.packageName)

        return when {
            resId == 0 ->
                Uri.fromFile(File(file))

            else ->
                Uri.Builder()
                    .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
                    .authority(context.packageName)
                    .appendPath("raw")
                    .appendPath(file)
                    .build()
        }
    }
}
