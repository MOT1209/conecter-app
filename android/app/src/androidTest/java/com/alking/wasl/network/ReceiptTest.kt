package com.alking.wasl.network

import android.content.ContentUris
import android.provider.MediaStore
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.alking.wasl.data.db.DatabaseHelper
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import java.io.DataOutputStream
import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.util.UUID
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager

@RunWith(AndroidJUnit4::class)
class ReceiptTest {

    /** The computer's side: it keeps the channel open and waits for the phone's word. */
    @Test
    fun saysSavedWhileTheSenderIsStillConnected() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val content = "وصل".toByteArray()
        val sha = MessageDigest.getInstance("SHA-256").digest(content)
        val id = UUID.randomUUID().toString()
        val token = UUID.randomUUID().toString()
        val name = "receipt-$id.txt"

        val receiver = TcpReceiver(context, DatabaseHelper(context))
        SessionRegistry.token = token
        approvedIncomingTransfers[id] =
            ApprovedIncoming(name, content.size.toLong(), sha.joinToString("") { "%02x".format(it) })
        receiver.start()
        try {
            connect().use { socket ->
                socket.soTimeout = 15_000 // waiting for the sender to hang up would run into this
                DataOutputStream(socket.outputStream).run {
                    write((id + token).toByteArray(Charsets.US_ASCII))
                    writeInt(0)
                    writeInt(content.size)
                    write(content)
                    write(sha)
                    flush()
                }
                assertEquals(RECEIPT_SAVED, socket.inputStream.read())
            }
        } finally {
            receiver.stop()
            SessionRegistry.token = null
            delete(name)
        }
    }

    private fun connect(): SSLSocket {
        // Any certificate will do here; the computer's pinning is tested on its side.
        val trustAll = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>, type: String) = Unit
            override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) = Unit
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }
        val factory = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trustAll), null) }.socketFactory
        repeat(150) {
            runCatching { return factory.createSocket("127.0.0.1", WaslPorts.DATA) as SSLSocket }
            Thread.sleep(200) // still starting
        }
        return factory.createSocket("127.0.0.1", WaslPorts.DATA) as SSLSocket
    }

    private fun delete(name: String) {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q) return
        val resolver = InstrumentationRegistry.getInstrumentation().targetContext.contentResolver
        val downloads = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        resolver.query(downloads, arrayOf(MediaStore.Downloads._ID), "${MediaStore.Downloads.DISPLAY_NAME} = ?", arrayOf(name), null)
            ?.use { while (it.moveToNext()) resolver.delete(ContentUris.withAppendedId(downloads, it.getLong(0)), null, null) }
    }
}
