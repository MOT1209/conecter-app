package com.alking.wasl.internet

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import java.io.File
import java.io.OutputStream

/** A file being received, into Downloads/Wasl. Others see it only once finished. */
class SavedFile private constructor(
    private val output: OutputStream,
    private val publish: () -> Unit,
    private val remove: () -> Unit,
    /** Where it ends up, for the history. */
    val where: String,
) {
    fun write(bytes: ByteArray, length: Int = bytes.size) = output.write(bytes, 0, length)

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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return inMediaStore(context, safe, type)
            @Suppress("DEPRECATION")
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            return inFolder(context, File(downloads, FOLDER), safe)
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
                where = "${Environment.DIRECTORY_DOWNLOADS}/$FOLDER/$name",
            )
        }

        /** A plain folder: Downloads before Android 10, or the app's own when that fails. */
        fun inFolder(context: Context, folder: File, name: String): SavedFile {
            folder.mkdirs()
            val file = freeName(folder, name)
            val part = File(folder, ".${file.name}.part")
            return SavedFile(
                part.outputStream(),
                publish = {
                    check(part.renameTo(file)) { "cannot rename $name" }
                    MediaScannerConnection.scanFile(context, arrayOf(file.path), null, null)
                },
                remove = { part.delete() },
                where = file.absolutePath,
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

/** The type the gallery goes by, from the name. */
fun typeOf(name: String): String =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()).orEmpty()

/** Moves [source] into Downloads/Wasl; it stays where it is if that fails. */
fun moveToDownloads(context: Context, source: File): Boolean {
    var saved: SavedFile? = null
    return runCatching {
        val output = SavedFile.create(context, source.name, typeOf(source.name))
        saved = output
        source.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            generateSequence { input.read(buffer).takeIf { it >= 0 } }.forEach { output.write(buffer, it) }
        }
        output.finish()
        check(source.delete()) { "cannot delete ${source.name}" }
    }.onFailure { saved?.discard() }.isSuccess
}
