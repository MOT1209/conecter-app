package com.alking.wasl.internet

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.WebResourceResponse
import androidx.core.content.IntentCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * What other apps share to Wasl. The page fetches each file from an address on
 * the site's own origin, which [open] answers, so nothing leaves the phone.
 */
class SharedItems(private val context: Context) {
    private data class Item(val uri: Uri, val name: String, val type: String)

    private val files = ConcurrentHashMap<String, Item>()
    private var texts = listOf<String>()
    private var waiting = listOf<String>()

    /** True when [intent] shares something. */
    @Synchronized
    fun take(intent: Intent): Boolean {
        if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) return false
        val uris = if (intent.action == Intent.ACTION_SEND) {
            listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
        } else {
            IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty().filterNotNull()
        }
        val added = uris.filter { isForeign(it, context.packageName) }.map { uri ->
            // The other app answers this, and may fail to.
            val type = runCatching { context.contentResolver.getType(uri) }.getOrNull()
                ?: intent.type?.takeIf { '*' !in it } ?: "application/octet-stream"
            val path = "$PATH${UUID.randomUUID()}"
            files[path] = Item(uri, nameOf(uri), type)
            path
        }
        // Apps often add a caption or their own advertising to files; only a text alone counts.
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.takeIf { uris.isEmpty() && it.isNotBlank() }
        waiting = waiting + added
        texts = texts + listOfNotNull(text)
        return added.isNotEmpty() || text != null
    }

    /** What the page has not been told about yet, as native.ts expects it; null if nothing. */
    @Synchronized
    fun message(): String? {
        if (waiting.isEmpty() && texts.isEmpty()) return null
        val list = JSONArray()
        for (path in waiting) {
            val item = files.getValue(path)
            list.put(JSONObject().put("url", path).put("name", item.name).put("type", item.type))
        }
        val shared = JSONObject().put("files", list)
        if (texts.isNotEmpty()) shared.put("text", texts.joinToString("\n"))
        waiting = emptyList()
        texts = emptyList()
        return JSONObject().put("shared", shared).toString()
    }

    /** The file at [path]; null when the address is not one of ours. */
    fun open(path: String): WebResourceResponse? {
        if (!path.startsWith(PATH)) return null
        val item = files.remove(path)
        val stream = item?.let { runCatching { context.contentResolver.openInputStream(it.uri) }.getOrNull() }
            ?: return WebResourceResponse("text/plain", null, 404, "Not found", emptyMap(), "".byteInputStream())
        return WebResourceResponse(item.type, null, stream)
    }

    private fun nameOf(uri: Uri): String = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
    }.getOrNull() ?: uri.lastPathSegment ?: "file"

    companion object {
        private const val PATH = "/app-shared/"

        /** An app may only share what it can reach itself: never a path, or one of our own files. */
        fun isForeign(uri: Uri, packageName: String): Boolean =
            uri.scheme == ContentResolver.SCHEME_CONTENT &&
                uri.authority?.substringAfterLast('@')?.startsWith(packageName) == false
    }
}
