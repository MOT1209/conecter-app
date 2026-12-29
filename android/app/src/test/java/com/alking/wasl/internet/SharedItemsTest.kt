package com.alking.wasl.internet

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class SharedItemsTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val shared = SharedItems(context)

    @Test fun `our own files and paths cannot be shared into the app`() {
        val foreign = { uri: String -> SharedItems.isForeign(Uri.parse(uri), "com.alking.wasl") }
        assertTrue(foreign("content://media/external/images/1"))
        assertFalse(foreign("file:///data/data/com.alking.wasl/shared_prefs/wasl_settings.xml"))
        assertFalse(foreign("content://com.alking.wasl.updates/camera/a.jpg"))
        assertFalse(foreign("content://0@com.alking.wasl.updates/camera/a.jpg"))
    }

    @Test fun `a shared file is announced and served once`() {
        val uri = Uri.parse("content://media/external/images/7")
        shadowOf(context.contentResolver).registerInputStream(uri, "jpeg".byteInputStream())
        assertTrue(shared.take(Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, uri)))

        val file = JSONObject(shared.message()!!).getJSONObject("shared").getJSONArray("files").getJSONObject(0)
        assertNull("announced twice", shared.message())
        assertEquals("jpeg", shared.open(file.getString("url"))!!.data.reader().readText())
        assertEquals(404, shared.open(file.getString("url"))!!.statusCode)
        assertNull(shared.open("/index.html"))
    }

    @Test fun `a text is shared, and opening the app shares nothing`() {
        assertFalse(shared.take(Intent(Intent.ACTION_MAIN)))
        assertTrue(shared.take(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "مرحبا")))
        assertEquals("مرحبا", JSONObject(shared.message()!!).getJSONObject("shared").getString("text"))
    }
}
