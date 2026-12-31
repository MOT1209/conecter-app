package com.alking.wasl.network

import android.content.Context
import android.util.Log
import com.alking.wasl.internet.SavedFile
import com.alking.wasl.internet.moveToDownloads
import com.alking.wasl.internet.typeOf
import com.alking.wasl.data.db.DatabaseHelper
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import javax.net.ssl.SSLServerSocket
import javax.net.ssl.SSLSocket

private const val TAG = "TcpReceiver"
private const val TCP_PORT = WaslPorts.DATA
private const val CHUNK_SIZE_LIMIT = 4 * 1024 * 1024 // 4 MB guard

/** Metadata for a transfer the user approved on the control channel. */
data class ApprovedIncoming(
    val fileName: String,
    val fileSize: Long,
    val checksum: String,
)

/**
 * Transfers the user approved on the control channel, keyed by transfer id.
 * The data channel writes nothing to disk for an id that is not in here — the
 * old code accepted every inbound connection unconditionally.
 */
internal val approvedIncomingTransfers =
    java.util.concurrent.ConcurrentHashMap<String, ApprovedIncoming>()

class TcpReceiver(
    private val context: Context,
    private val dbHelper: DatabaseHelper,
) {
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private val _incomingTransfer = MutableStateFlow<TransferState?>(null)
    val incomingTransfer: StateFlow<TransferState?> = _incomingTransfer

    @Volatile private var serverSocket: SSLServerSocket? = null
    @Volatile private var running = false

    fun start() {
        if (running) return
        running = true
        scope.launch { listenLoop() }
        scope.launch { showOldFiles() }
    }

    /** Where files went up to 0.5.0, out of the owner's reach. */
    private fun appFolder() = File(context.getExternalFilesDir(null), "Wasl")

    private fun showOldFiles() {
        appFolder().listFiles { file -> file.isFile && !file.name.startsWith("incoming_") && !file.name.startsWith(".") }
            ?.forEach { old -> moveToDownloads(context, old) }
    }

    fun stop() {
        running = false
        runCatching { serverSocket?.close() }
        scope.cancel()
    }

    private suspend fun listenLoop() {
        try {
            // TLS in this direction too: the desktop pins the fingerprint it
            // learned over the authenticated control channel.
            val factory = LocalTlsServer.serverSocketFactory(context)
            val ss = bind(factory) ?: return
            serverSocket = ss
            Log.d(TAG, "TLS receiver listening on port $TCP_PORT")

            while (running) {
                val client = withContext(Dispatchers.IO) { ss.accept() as SSLSocket }
                scope.launch { handleConnection(client) }
            }
        } catch (e: Exception) {
            if (running) Log.e(TAG, "TLS server error", e)
        }
    }

    /**
     * The port can be busy for a while, held by a connection that just ended or
     * by one of the phone's own outgoing connections, so this keeps trying.
     */
    private suspend fun bind(factory: javax.net.ssl.SSLServerSocketFactory): SSLServerSocket? {
        while (running) {
            val socket = factory.createServerSocket() as SSLServerSocket
            try {
                socket.reuseAddress = true
                socket.bind(java.net.InetSocketAddress(TCP_PORT))
                return socket
            } catch (e: java.io.IOException) {
                Log.w(TAG, "wasl: port $TCP_PORT is busy, trying again", e)
                runCatching { socket.close() }
                delay(1_000)
            }
        }
        return null
    }

    private suspend fun handleConnection(socket: SSLSocket) = withContext(Dispatchers.IO) {
        Log.d(TAG, "Incoming TCP connection from ${socket.inetAddress.hostAddress}")
        var saved: SavedFile? = null
        var finished = false
        try {
            val ins = socket.getInputStream()

            // ── Read preamble: transfer_id (36) + session token (36) ─────────
            val preamble = ByteArray(72)
            var read = 0
            while (read < 72) {
                val n = ins.read(preamble, read, 72 - read)
                if (n < 0) { Log.e(TAG, "EOF reading preamble"); return@withContext }
                read += n
            }
            val transferId = String(preamble, 0, 36, Charsets.US_ASCII)
            val token = String(preamble, 36, 36, Charsets.US_ASCII)

            // ── The token must match our live control session ────────────────
            val expected = SessionRegistry.token
            if (expected == null || token != expected) {
                Log.e(TAG, "[SECURITY] رُفض نقل برمز جلسة غير مطابق: $transferId")
                return@withContext
            }

            // ── The user must have approved this transfer already ─────────────
            val approved = approvedIncomingTransfers.remove(transferId)
            if (approved == null) {
                Log.e(TAG, "[SECURITY] رُفض نقل غير موافَق عليه: $transferId")
                return@withContext
            }
            Log.d(TAG, "Receiving approved file for transfer_id=$transferId")

            // ── Prepare output file ───────────────────────────────────────────
            val name = SavedFile.safeName(
                (pendingTransferNames.remove(transferId) ?: approved.fileName).ifBlank { "received_$transferId" },
            )
            // Hidden until finish(), so nothing unverified ever shows up.
            val output = runCatching { SavedFile.create(context, name, typeOf(name)) }
                .getOrElse { SavedFile.inFolder(context, appFolder(), name) }
            saved = output
            val bufferedIn = java.io.BufferedInputStream(ins, 256 * 1024)

            // Whole-file digest — per-chunk checksums come from the sender, so the
            // file is verified against the hash from the offer before it is kept.
            val wholeFile = MessageDigest.getInstance("SHA-256")
            // Reused per chunk instead of allocating a fresh digest and a fresh
            // 1 MB array for every megabyte received.
            val chunkDigest = MessageDigest.getInstance("SHA-256")
            val dataBuf = ByteArray(CHUNK_SIZE_LIMIT)
            val checksumBuf = ByteArray(32)

            var totalReceived = 0L
            var chunkIndex = 0
            val header = ByteArray(8)

            _incomingTransfer.value = TransferState(
                id = transferId, fileName = "جارٍ الاستقبال...",
                fileSize = 0, bytesTransferred = 0, progress = 0.0,
                speedMbps = 0.0, status = "TRANSFERRING"
            )

            val startTime = System.currentTimeMillis()

            // Stops at the declared size: a sender waiting for its receipt does not close.
            while (totalReceived < approved.fileSize) {
                // Read 8-byte frame header
                val hRead = bufferedIn.readNBytes(header, 0, 8)
                if (hRead < 8) break // end of stream

                val idx     = header.toInt32BE(0)
                val dataLen = header.toInt32BE(4)

                if (dataLen <= 0 || dataLen > CHUNK_SIZE_LIMIT) {
                    Log.e(TAG, "Suspicious dataLen=$dataLen at chunk #$idx, aborting")
                    break
                }

                if (bufferedIn.readNBytes(dataBuf, 0, dataLen) < dataLen) {
                    Log.e(TAG, "Truncated data on chunk #$idx"); break
                }
                if (bufferedIn.readNBytes(checksumBuf, 0, 32) < 32) {
                    Log.e(TAG, "Truncated checksum on chunk #$idx"); break
                }

                // Verify SHA-256
                chunkDigest.reset()
                chunkDigest.update(dataBuf, 0, dataLen)
                if (!chunkDigest.digest().contentEquals(checksumBuf)) {
                    Log.e(TAG, "Checksum mismatch on chunk #$idx — aborting")
                    _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
                    return@withContext
                }

                output.write(dataBuf, dataLen)
                wholeFile.update(dataBuf, 0, dataLen)
                totalReceived += dataLen
                chunkIndex++

                // A sender must not exceed the size declared in its offer.
                if (totalReceived > approved.fileSize) {
                    Log.e(TAG, "[SECURITY] $transferId تجاوز الحجم المعلن — إجهاض")
                    _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
                    return@withContext
                }

                val elapsed = (System.currentTimeMillis() - startTime) / 1000.0
                val speed = if (elapsed > 0) totalReceived / (elapsed * 1024 * 1024) else 0.0

                _incomingTransfer.value = _incomingTransfer.value?.copy(
                    bytesTransferred = totalReceived,
                    speedMbps = speed
                )
            }

            if (totalReceived != approved.fileSize) {
                Log.e(TAG, "$transferId ended at $totalReceived of ${approved.fileSize} bytes")
                _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
                return@withContext
            }

            // Verify the whole file against the hash the sender committed to.
            if (approved.checksum.isNotBlank()) {
                val actual = wholeFile.digest().joinToString("") { "%02x".format(it) }
                if (!actual.equals(approved.checksum, ignoreCase = true)) {
                    Log.e(TAG, "[SECURITY] $transferId فشل التحقق من سلامة الملف — حذف")
                    _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
                    return@withContext
                }
            }

            output.finish()
            finished = true
            // A computer up to 0.5.1 has hung up by now; that is fine.
            runCatching { socket.outputStream.apply { write(RECEIPT_SAVED); flush() } }

            dbHelper.insertOrUpdateTransfer(
                id = transferId,
                deviceId = null,
                direction = "INCOMING",
                fileName = name,
                filePath = output.where,
                fileSize = totalReceived,
                checksum = null,
                status = "COMPLETED",
                progress = 1.0,
                bytesTransferred = totalReceived
            )

            _incomingTransfer.value = _incomingTransfer.value?.copy(
                fileName = name,
                fileSize = totalReceived,
                bytesTransferred = totalReceived,
                progress = 1.0,
                status = "COMPLETED"
            )

            Log.d(TAG, "File received: ${output.where} ($totalReceived bytes)")
        } catch (e: Exception) {
            Log.e(TAG, "Error receiving file", e)
            _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
        } finally {
            if (!finished) saved?.discard()
            runCatching { socket.close() }
        }
    }

    private fun ByteArray.toInt32BE(offset: Int): Int =
        ((this[offset].toInt() and 0xFF) shl 24) or
        ((this[offset + 1].toInt() and 0xFF) shl 16) or
        ((this[offset + 2].toInt() and 0xFF) shl 8) or
        (this[offset + 3].toInt() and 0xFF)

    // Blocking read of exactly n bytes (or fewer if EOF)
    private fun java.io.InputStream.readNBytes(buf: ByteArray, off: Int, len: Int): Int {
        var total = 0
        while (total < len) {
            val n = read(buf, off + total, len - total)
            if (n < 0) break
            total += n
        }
        return total
    }

    private fun java.io.InputStream.readNBytes(len: Int): ByteArray {
        val buf = ByteArray(len)
        readNBytes(buf, 0, len)
        return buf
    }
}
