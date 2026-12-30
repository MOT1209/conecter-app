package com.alking.wasl.internet

import android.os.Environment
import android.provider.MediaStore
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class ReceivedFilesTest {
    /** What 0.5.0 left in the app's own folder shows up in Downloads. */
    @Test fun movesAFileToDownloads() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val name = "wasl-${System.currentTimeMillis()}.jpg"
        val source = File(context.cacheDir, name).apply { writeBytes(ByteArray(200_000) { it.toByte() }) }

        assertTrue(moveToDownloads(context, source))
        assertFalse(source.exists())

        context.contentResolver.query(
            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
            arrayOf(MediaStore.Downloads.SIZE, MediaStore.Downloads.MIME_TYPE, MediaStore.Downloads.RELATIVE_PATH),
            "${MediaStore.Downloads.DISPLAY_NAME} = ?", arrayOf(name), null,
        )!!.use {
            assertTrue(it.moveToFirst())
            assertEquals(200_000, it.getInt(0))
            assertEquals("image/jpeg", it.getString(1))
            assertEquals("${Environment.DIRECTORY_DOWNLOADS}/Wasl/", it.getString(2))
        }
    }
}
