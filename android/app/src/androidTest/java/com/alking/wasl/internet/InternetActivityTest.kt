package com.alking.wasl.internet

import android.app.Activity
import android.content.Intent
import android.os.Environment
import android.provider.MediaStore
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.alking.wasl.BuildConfig
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * Receives a file in the real screen from a second page, which plays the other
 * device. Needs the site at BuildConfig.SITE_URL; see the CI job.
 */
@RunWith(AndroidJUnit4::class)
class InternetActivityTest {
    private lateinit var activity: Activity

    @Test fun receivesAndSavesToDownloads() {
        ActivityScenario.launch(InternetActivity::class.java).use { scenario ->
            scenario.onActivity { activity = it }
            val app = onMain { find(activity.window.decorView as ViewGroup)!! }
            val other = onMain {
                WebView(activity).also {
                    it.settings.javaScriptEnabled = true
                    it.settings.domStorageEnabled = true
                    it.webViewClient = android.webkit.WebViewClient()
                    activity.addContentView(it, ViewGroup.LayoutParams(400, 400))
                    it.loadUrl(BuildConfig.SITE_URL)
                }
            }
            until(app, "!!document.querySelector('input[type=file]')")
            assertEquals("the site gets the bridge", "object", js(app, "typeof waslApp"))

            // Two pieces' worth, with every byte value.
            until(other, "!!document.querySelector('input[type=file][multiple]')")
            js(other, """
                const data = new DataTransfer();
                const bytes = new Uint8Array(2000000).map((_, i) => i * 7);
                data.items.add(new File([bytes], 'تجربة.bin', { type: 'application/octet-stream' }));
                const input = document.querySelector('input[type=file][multiple]');
                input.files = data.files;
                input.dispatchEvent(new Event('change', { bubbles: true }));
            """)
            until(other, "!!document.querySelector('input.link')")
            val link = js(other, "document.querySelector('input.link').value")
            assertTrue(link, link.startsWith(BuildConfig.SITE_URL + "/#"))

            js(app, "location.href = '$link'")
            until(app, "!!document.querySelector('.row[data-status=offered] .primary')")
            js(app, "document.querySelector('.row[data-status=offered] .primary').click()")
            until(app, "!!document.querySelector('.row[data-status=done] .primary')")
            js(app, "document.querySelector('.row[data-status=done] .primary').click()")

            val saved = waitFor("the file in Downloads") { download("تجربة.bin") }
            assertEquals(2_000_000, saved.size)
            assertTrue("content differs", saved.indices.all { saved[it] == (it * 7).toByte() })
        }
    }

    @Test fun sendsWhatTheGalleryShares() {
        val context = androidx.test.core.app.ApplicationProvider.getApplicationContext<android.content.Context>()
        val uri = context.contentResolver.insert(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            android.content.ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, "from-gallery.jpg")
                put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            },
        )!!
        context.contentResolver.openOutputStream(uri)!!.use { it.write(ByteArray(5000)) }
        val intent = Intent(context, InternetActivity::class.java)
            .setAction(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, uri)
        ActivityScenario.launch<InternetActivity>(intent).use { scenario ->
            scenario.onActivity { activity = it }
            val app = onMain { find(activity.window.decorView as ViewGroup)!! }
            until(app, "document.querySelector('.row .name')?.innerText.startsWith('from-gallery') === true")
            until(app, "!!document.querySelector('input.link')")
        }
    }

    /** Only finished files: a pending one is still being written. */
    private fun download(name: String): ByteArray? {
        val resolver = activity.contentResolver
        val table = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        return resolver.query(
            table, arrayOf(MediaStore.Downloads._ID),
            "${MediaStore.Downloads.DISPLAY_NAME} = ? AND ${MediaStore.Downloads.RELATIVE_PATH} = ? AND ${MediaStore.Downloads.IS_PENDING} = 0",
            arrayOf(name, "${Environment.DIRECTORY_DOWNLOADS}/Wasl/"), null,
        )?.use { rows ->
            if (!rows.moveToFirst()) return null
            val uri = android.content.ContentUris.withAppendedId(table, rows.getLong(0))
            resolver.openInputStream(uri)?.use { it.readBytes() }
        }
    }

    private fun find(view: ViewGroup): WebView? =
        (0 until view.childCount).map(view::getChildAt).firstNotNullOfOrNull {
            it as? WebView ?: (it as? ViewGroup)?.let(::find)
        }

    private fun <T> onMain(block: () -> T): T {
        val result = CompletableFuture<T>()
        activity.runOnUiThread { runCatching(block).fold(result::complete, result::completeExceptionally) }
        return result.get(20, TimeUnit.SECONDS)
    }

    /** The value of [code], or of nothing if it is statements. */
    private fun js(web: WebView, code: String): String {
        val result = CompletableFuture<String>()
        val script = if (code.contains(";\n")) "(() => { $code })()" else code
        activity.runOnUiThread { web.evaluateJavascript(script) { result.complete(it) } }
        return JSONTokener(result.get(20, TimeUnit.SECONDS)).nextValue().toString()
    }

    private fun until(web: WebView, condition: String) {
        try {
            waitFor(condition) { true.takeIf { js(web, condition) == "true" } }
        } catch (e: AssertionError) {
            throw AssertionError("${e.message}; the page says: ${js(web, "document.body.innerText")}")
        }
    }

    private fun <T : Any> waitFor(what: String, probe: () -> T?): T {
        val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(60)
        while (System.nanoTime() < end) {
            probe()?.let { return it }
            Thread.sleep(300)
        }
        throw AssertionError("timed out waiting for: $what")
    }
}
