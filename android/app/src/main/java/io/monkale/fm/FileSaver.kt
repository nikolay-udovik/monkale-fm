package io.monkale.fm

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import java.io.File
import java.io.IOException

/** `monkaleShell.saveFile`: puts bytes in the user-visible Downloads folder. */
object FileSaver {
    /** A file name with no path parts; never empty. */
    fun safeName(raw: String): String {
        val n = raw.substringAfterLast('/').substringAfterLast('\\').replace(Regex("""[\u0000-\u001f:*?"<>|]"""), "_").trim().trimStart('.')
        return n.ifEmpty { "download" }
    }

    /** Decodes the base64 payload, with or without a `data:...;base64,` prefix. */
    fun decode(b64: String): ByteArray {
        val i = b64.indexOf("base64,")
        val payload = if (b64.startsWith("data:") && i >= 0) b64.substring(i + 7) else b64
        return Base64.decode(payload, Base64.DEFAULT)
    }

    /** Writes the file and returns the display name it got (the system may rename on a clash). Throws IOException. */
    fun save(context: Context, name: String, mime: String, bytes: ByteArray): String {
        val safe = safeName(name)
        val type = mime.ifBlank { "application/octet-stream" }
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) saveMediaStore(context, safe, type, bytes) else saveLegacy(context, safe, type, bytes)
    }

    @android.annotation.SuppressLint("NewApi") // only called on API 29+ (see save)
    private fun saveMediaStore(context: Context, name: String, mime: String, bytes: ByteArray): String {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, mime)
            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("no Downloads access")
        try {
            (resolver.openOutputStream(uri) ?: throw IOException("cannot open the new file")).use { it.write(bytes) }
            val done = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
            resolver.update(uri, done, null, null)
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw if (e is IOException) e else IOException(e)
        }
        resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) return it.getString(0)
        }
        return name
    }

    @Suppress("DEPRECATION")
    private fun saveLegacy(context: Context, name: String, mime: String, bytes: ByteArray): String {
        val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        if (!dir.isDirectory && !dir.mkdirs()) throw IOException("no Downloads folder")
        var file = File(dir, name)
        val dot = name.lastIndexOf('.').takeIf { it > 0 } ?: name.length
        var i = 1
        while (file.exists()) file = File(dir, name.substring(0, dot) + " ($i)" + name.substring(dot)).also { i++ }
        file.writeBytes(bytes)
        MediaScannerConnection.scanFile(context, arrayOf(file.path), arrayOf(mime), null)
        return file.name
    }
}
