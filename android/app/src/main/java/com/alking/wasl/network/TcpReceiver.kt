package com.alking.wasl.network

import android.content.Context
import android.util.Log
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
            val ss = factory.createServerSocket(TCP_PORT) as SSLServerSocket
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

    private suspend fun handleConnection(socket: SSLSocket) = withContext(Dispatchers.IO) {
        Log.d(TAG, "Incoming TCP connection from ${socket.inetAddress.hostAddress}")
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
            val downloadsDir = File(context.getExternalFilesDir(null), "Wasl").also { it.mkdirs() }
            val originalName = pendingTransferNames.remove(transferId) ?: approved.fileName
            val tempFile = File(downloadsDir, "incoming_$transferId.tmp")
            val fos = java.io.BufferedOutputStream(FileOutputStream(tempFile), 256 * 1024)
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

            while (true) {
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
                    fos.close()
                    tempFile.delete()
                    _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
                    return@withContext
                }

                fos.write(dataBuf, 0, dataLen)
                wholeFile.update(dataBuf, 0, dataLen)
                totalReceived += dataLen
                chunkIndex++

                // A sender must not exceed the size declared in its offer.
                if (approved.fileSize in 1..Long.MAX_VALUE && totalReceived > approved.fileSize) {
                    Log.e(TAG, "[SECURITY] $transferId تجاوز الحجم المعلن — إجهاض")
                    fos.close(); tempFile.delete()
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

            fos.close()

            // Verify the whole file against the hash the sender committed to.
            if (approved.checksum.isNotBlank()) {
                val actual = wholeFile.digest().joinToString("") { "%02x".format(it) }
                if (!actual.equals(approved.checksum, ignoreCase = true)) {
                    Log.e(TAG, "[SECURITY] $transferId فشل التحقق من سلامة الملف — حذف")
                    tempFile.delete()
                    _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
                    return@withContext
                }
            }

            // Rename temp file using original filename (or fallback to transferId)
            val finalFile = resolveUniquePath(downloadsDir, originalName.ifBlank { "received_$transferId" })
            tempFile.renameTo(finalFile)

            dbHelper.insertOrUpdateTransfer(
                id = transferId,
                deviceId = null,
                direction = "INCOMING",
                fileName = finalFile.name,
                filePath = finalFile.absolutePath,
                fileSize = totalReceived,
                checksum = null,
                status = "COMPLETED",
                progress = 1.0,
                bytesTransferred = totalReceived
            )

            _incomingTransfer.value = _incomingTransfer.value?.copy(
                fileName = finalFile.name,
                fileSize = totalReceived,
                bytesTransferred = totalReceived,
                progress = 1.0,
                status = "COMPLETED"
            )

            Log.d(TAG, "File received: ${finalFile.absolutePath} ($totalReceived bytes)")
        } catch (e: Exception) {
            Log.e(TAG, "Error receiving file", e)
            _incomingTransfer.value = _incomingTransfer.value?.copy(status = "FAILED")
        } finally {
            runCatching { socket.close() }
        }
    }

    private fun resolveUniquePath(dir: File, baseName: String): File {
        // Security: strip any path components from baseName
        val safeName = File(baseName).name.ifBlank { "received_file" }
        var candidate = File(dir, safeName)
        var i = 1
        while (candidate.exists()) {
            candidate = File(dir, "${safeName}_$i")
            i++
        }
        // Path traversal guard: ensure final path stays inside downloadsDir
        val canonicalDir = dir.canonicalPath
        val canonicalCandidate = candidate.canonicalPath
        if (!canonicalCandidate.startsWith(canonicalDir + File.separator) &&
            canonicalCandidate != canonicalDir) {
            Log.e(TAG, "[SECURITY] Path traversal blocked: $canonicalCandidate")
            return File(dir, "safe_${java.util.UUID.randomUUID()}")
        }
        return candidate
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
