package com.alking.wasl.internet

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * What the page can ask of the app, as `window.waslApp` (web/src/lib/native.ts).
 * Only the site itself gets that object, and it can only do what is listed here:
 * save a file it was given into Downloads, share a text, say it is busy, notify,
 * and ask what other apps shared.
 */
class WebBridge(
    private val context: Context,
    web: WebView,
    site: Uri,
    private val share: (String) -> Unit,
    private val busy: (Boolean) -> Unit,
    private val notify: (String) -> Unit,
    private val shared: SharedItems,
) {
    private val main = Handler(Looper.getMainLooper())
    /** One thread, so the pieces of a file are written in order. */
    private val worker = Executors.newSingleThreadExecutor()
    private val open = HashMap<String, SavedFile>()
    /** Set once the page is ready for what other apps share. */
    private var page: JavaScriptReplyProxy? = null

    init {
        // Without it, in a very old WebView, the page offers no saving through the app.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            val origin = "${site.scheme}://${site.encodedAuthority}"
            WebViewCompat.addWebMessageListener(web, "waslApp", setOf(origin)) { _, message, _, isMainFrame, reply ->
                val data = message.data
                if (isMainFrame && data != null) receive(data, reply)
            }
        }
    }

    private fun receive(data: String, reply: JavaScriptReplyProxy) {
        worker.execute {
            val message = JSONObject(data)
            when (message.getString("op")) {
                "share" -> main.post { share(message.getString("text")) }
                "notify" -> main.post { notify(message.getString("text")) }
                "shared" -> main.post { page = reply; deliverShared() }
                "busy" -> main.post { busy(message.getBoolean("on")) }
                else -> {
                    val id = message.getString("id")
                    val error = try {
                        file(id, message)
                        null
                    } catch (e: Exception) {
                        open.remove(id)?.discard()
                        e.message ?: e.javaClass.simpleName
                    }
                    val answer = JSONObject().put("id", id).put("error", error).toString()
                    main.post { reply.postMessage(answer) }
                }
            }
        }
    }

    private fun file(id: String, message: JSONObject) {
        when (val op = message.getString("op")) {
            "open" -> open[id] = SavedFile.create(context, message.getString("name"), message.optString("type"))
            "write" -> open.getValue(id).write(Base64.decode(message.getString("data"), Base64.DEFAULT))
            "close" -> { open.getValue(id).finish(); open.remove(id) }
            "discard" -> open.remove(id)?.discard()
            else -> error("unknown: $op")
        }
    }

    /** On the main thread. Until the page asks, it waits. */
    fun deliverShared() {
        val page = page ?: return
        shared.message()?.let(page::postMessage)
    }

    /** The page is being replaced; the next one asks again. */
    fun forgetPage() { page = null }

    fun close() {
        page = null
        worker.execute { open.values.forEach { it.discard() }; open.clear() }
        worker.shutdown()
    }
}
