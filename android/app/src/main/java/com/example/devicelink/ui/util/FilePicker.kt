package com.example.devicelink.ui.util

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import java.io.File

private const val TAG = "FilePicker"

/**
 * The transfer layer streams a real [File], but the system picker hands back a
 * `content://` URI that is not a filesystem path. Copy the picked content into
 * the app cache under its original display name and return that file.
 *
 * Returns null when the URI cannot be opened.
 */
fun copyUriToCache(context: Context, uri: Uri): File? {
    val name = displayName(context, uri) ?: "shared_file"
    val outDir = File(context.cacheDir, "outgoing").also { it.mkdirs() }

    // Keep the original name so the receiver sees something meaningful, but make
    // the on-disk copy unique so two sends of the same name cannot collide.
    val safeName = File(name).name.ifBlank { "shared_file" }
    val dest = File(outDir, safeName).let { candidate ->
        if (!candidate.exists()) candidate
        else File(outDir, "${System.currentTimeMillis()}_$safeName")
    }

    return runCatching {
        context.contentResolver.openInputStream(uri)?.use { input ->
            dest.outputStream().use { output -> input.copyTo(output) }
        } ?: return null
        dest
    }.onFailure { Log.e(TAG, "تعذّر نسخ الملف المختار", it) }.getOrNull()
}

/** Human-readable file name behind a content URI. */
private fun displayName(context: Context, uri: Uri): String? {
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { cursor ->
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && cursor.moveToFirst()) return cursor.getString(idx)
        }
    return uri.lastPathSegment
}
