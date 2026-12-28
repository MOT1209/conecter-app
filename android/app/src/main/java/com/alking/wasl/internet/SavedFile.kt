package com.alking.wasl.internet

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.io.OutputStream

/** A file being written to Downloads/Wasl. Others see it only once finished. */
class SavedFile private constructor(
    private val output: OutputStream,
    private val publish: () -> Unit,
    private val remove: () -> Unit,
) {
    fun write(bytes: ByteArray) = output.write(bytes)

    fun finish() {
        output.close()
        publish()
    }

    fun discard() {
        runCatching { output.close() }
        runCatching { remove() }
    }

    companion object {
        private const val FOLDER = "Wasl"

        fun create(context: Context, name: String, type: String): SavedFile {
            val safe = safeName(name)
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) inMediaStore(context, safe, type)
            else inFolder(context, safe)
        }

        /** The name comes from another device: it must not lead out of the folder. */
        fun safeName(name: String): String {
            val clean = name.replace(Regex("""[\\/:*?"<>|\p{Cntrl}]"""), "_").trim().trimStart('.')
            if (clean.length <= 150) return clean.ifEmpty { "file" }
            val dot = clean.lastIndexOf('.').takeIf { it > clean.length - 20 } ?: clean.length
            return clean.take(150 - (clean.length - dot)) + clean.substring(dot)
        }

        @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
        private fun inMediaStore(context: Context, name: String, type: String): SavedFile {
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                if (type.isNotEmpty()) put(MediaStore.Downloads.MIME_TYPE, type)
                put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$FOLDER")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }) ?: error("cannot create $name")
            val output = resolver.openOutputStream(uri) ?: error("cannot write $name")
            return SavedFile(
                output,
                publish = {
                    resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
                },
                remove = { resolver.delete(uri, null, null) },
            )
        }

        private fun inFolder(context: Context, name: String): SavedFile {
            @Suppress("DEPRECATION")
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            val folder = File(downloads, FOLDER).apply { mkdirs() }
            val file = freeName(folder, name)
            val part = File(folder, ".${file.name}.part")
            return SavedFile(
                part.outputStream(),
                publish = {
                    check(part.renameTo(file)) { "cannot rename $name" }
                    MediaScannerConnection.scanFile(context, arrayOf(file.path), null, null)
                },
                remove = { part.delete() },
            )
        }

        /** "a.txt", then "a (1).txt", as the system does on newer versions. */
        fun freeName(folder: File, name: String): File {
            val dot = name.lastIndexOf('.').takeIf { it > 0 } ?: name.length
            return generateSequence(0) { it + 1 }
                .map { File(folder, if (it == 0) name else "${name.take(dot)} ($it)${name.substring(dot)}") }
                .first { !it.exists() }
        }
    }
}
