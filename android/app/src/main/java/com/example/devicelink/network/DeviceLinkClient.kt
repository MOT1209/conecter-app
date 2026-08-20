package com.example.devicelink.network

import android.content.Context
import android.util.Log
import com.example.devicelink.data.db.DatabaseHelper
import io.ktor.client.*
import io.ktor.client.plugins.websocket.*
import io.ktor.serialization.kotlinx.*
import io.ktor.websocket.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.Socket
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.Job

@Serializable
data class TransferState(
    val id: String,
    val fileName: String,
    val fileSize: Long,
    val bytesTransferred: Long,
    val progress: Double,
    val speedMbps: Double,
    val status: String // "CONNECTING", "TRANSFERRING", "PAUSED", "COMPLETED", "FAILED"
)

class DeviceLinkClient(
    private val context: Context,
    private val dbHelper: DatabaseHelper
) {
    private val tag = "DeviceLinkClient"
    private val client = HttpClient {
        install(WebSockets) {
            contentConverter = KotlinxWebsocketSerializationConverter(Json)
        }
    }

    private var wsSession: DefaultClientWebSocketSession? = null
    private val coroutineScope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private val _currentTransfer = MutableStateFlow<TransferState?>(null)
    val currentTransfer: StateFlow<TransferState?> = _currentTransfer

    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected

    private var activeJob: Job? = null
    private var heartbeatJob: Job? = null
    @Volatile private var isPaused = false

    private val _lastReceivedClipboard = MutableStateFlow("")
    val lastReceivedClipboard: StateFlow<String> = _lastReceivedClipboard

    private val _lastReceivedLink = MutableStateFlow("")
    val lastReceivedLink: StateFlow<String> = _lastReceivedLink

    private fun getDeviceId(): String {
        val androidId = android.provider.Settings.Secure.getString(
            context.contentResolver,
            android.provider.Settings.Secure.ANDROID_ID
        ) ?: UUID.randomUUID().toString()
        return "android_${androidId.take(8)}"
    }

    fun connectToPC(ip: String, port: Int, deviceId: String, deviceName: String) {
        coroutineScope.launch {
            try {
                Log.d(tag, "Connecting to WebSocket at ws://$ip:$port")
                client.webSocket(host = ip, port = port, path = "/control") {
                    wsSession = this
                    _isConnected.value = true
                    dbHelper.insertDevice(deviceId, deviceName, "WINDOWS", "")
                    
                    Log.d(tag, "WebSocket connection established")

                    // Announce ourselves — use ANDROID_ID (no hardware serial)
                    val androidId = android.provider.Settings.Secure.getString(
                        context.contentResolver,
                        android.provider.Settings.Secure.ANDROID_ID
                    ) ?: java.util.UUID.randomUUID().toString()
                    val deviceName = android.os.Build.MODEL
                        .replace("\\", "").replace("\"", "").replace("\n", "")
                    val hello = buildJsonObject {
                        put("type", "HELLO")
                        put("device_id", "android_${androidId.take(8)}")
                        put("device_name", deviceName)
                        put("tcp_port", 50322)
                    }
                    send(Frame.Text(hello.toString()))

                    // Start heartbeat
                    startHeartbeat()

                    // Keep listening for incoming control messages
                    for (frame in incoming) {
                        if (frame is Frame.Text) {
                            val text = frame.readText()
                            handleIncomingControlMessage(text, ip)
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e(tag, "WebSocket connection failed", e)
                _isConnected.value = false
            } finally {
                _isConnected.value = false
                wsSession = null
                stopHeartbeat()
            }
        }
    }

    private fun handleIncomingControlMessage(messageText: String, serverIp: String) {
        Log.d(tag, "Received control message: $messageText")
        try {
            val json = Json.parseToJsonElement(messageText)
            val type = json.jsonObject["type"]?.toString()?.replace("\"", "")
            val payload = json.jsonObject["payload"]?.jsonObject

            if (type == "TRANSFER_RESPONSE" && payload != null) {
                val accepted = payload["accepted"]?.toString()?.toBoolean() ?: false
                val transferId = payload["transfer_id"]?.toString()?.replace("\"", "") ?: ""
                if (accepted) {
                    Log.d(tag, "Transfer accepted, starting TCP Stream...")
                    val transferDetails = dbHelper.getTransferHistory().find { it["id"] == transferId }
                    if (transferDetails != null) {
                        val filePath = transferDetails["file_path"] as String
                        startTcpSendStream(serverIp, 50322, transferId, File(filePath))
                    }
                } else {
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "REJECTED")
                }
            } else if (type == "TRANSFER_CONTROL" && payload != null) {
                val action = payload["action"]?.toString()?.replace("\"", "")
                if (action == "PAUSE") {
                    isPaused = true
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "PAUSED")
                } else if (action == "RESUME") {
                    isPaused = false
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "TRANSFERRING")
                } else if (action == "CANCEL") {
                    activeJob?.cancel()
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "CANCELLED")
                }
            } else if (type == "HEARTBEAT_ACK") {
                Log.d(tag, "Heartbeat acknowledged")
            } else if (type == "CLIPBOARD_SYNC") {
                val content = payload?.get("content")?.toString()?.replace("\"", "") ?: ""
                Log.d(tag, "Clipboard received: ${content.take(50)}...")
                _lastReceivedClipboard.value = content
            } else if (type == "LINK_SHARE") {
                val url = payload?.get("url")?.toString()?.replace("\"", "") ?: ""
                Log.d(tag, "Link received: $url")
                _lastReceivedLink.value = url
            }
        } catch (e: Exception) {
            Log.e(tag, "Failed to parse control message", e)
        }
    }

    private fun startHeartbeat() {
        heartbeatJob?.cancel()
        heartbeatJob = coroutineScope.launch {
            while (isActive) {
                delay(15_000)
                try {
                    val heartbeat = buildJsonObject {
                        put("type", "HEARTBEAT")
                        put("device_id", getDeviceId())
                    }
                    wsSession?.send(Frame.Text(heartbeat.toString()))
                } catch (e: Exception) {
                    Log.e(tag, "Heartbeat failed", e)
                }
            }
        }
    }

    private fun stopHeartbeat() {
        heartbeatJob?.cancel()
        heartbeatJob = null
    }

    fun sendClipboardSync(content: String) {
        if (content.isBlank() || content.length > 1_000_000) return
        val message = buildJsonObject {
            put("type", "CLIPBOARD_SYNC")
            put("device_id", getDeviceId())
            put("timestamp", System.currentTimeMillis())
            putJsonObject("payload") {
                put("content", content)
                put("content_type", "text")
            }
        }
        coroutineScope.launch {
            try {
                wsSession?.send(Frame.Text(message.toString()))
                Log.d(tag, "Clipboard sync sent")
            } catch (e: Exception) {
                Log.e(tag, "Failed to send clipboard sync", e)
            }
        }
    }

    fun sendLinkShare(url: String) {
        if (url.isBlank()) return
        val message = buildJsonObject {
            put("type", "LINK_SHARE")
            put("device_id", getDeviceId())
            put("timestamp", System.currentTimeMillis())
            putJsonObject("payload") {
                put("url", url)
            }
        }
        coroutineScope.launch {
            try {
                wsSession?.send(Frame.Text(message.toString()))
                Log.d(tag, "Link share sent: $url")
            } catch (e: Exception) {
                Log.e(tag, "Failed to send link share", e)
            }
        }
    }

    fun requestSendFile(file: File, ip: String, port: Int, targetDeviceId: String) {
        val transferId = UUID.randomUUID().toString()
        val totalSize = file.length()
        val checksum = calculateSHA256(file)

        dbHelper.insertOrUpdateTransfer(
            transferId, targetDeviceId, "OUTGOING", file.name,
            file.absolutePath, totalSize, checksum, "CONNECTING", 0.0, 0
        )

        _currentTransfer.value = TransferState(
            id = transferId,
            fileName = file.name,
            fileSize = totalSize,
            bytesTransferred = 0,
            progress = 0.0,
            speedMbps = 0.0,
            status = "CONNECTING"
        )

        val requestJson = buildJsonObject {
            put("type", "TRANSFER_REQUEST")
            put("timestamp", System.currentTimeMillis())
            putJsonObject("payload") {
                put("transfer_id", transferId)
                put("sender_device_id", getDeviceId())
                put("total_files", 1)
                put("total_size_bytes", totalSize)
                putJsonArray("files") {
                    add(buildJsonObject {
                        put("file_id", transferId)
                        put("file_name", file.name)
                        put("file_size", totalSize)
                        put("checksum_sha256", checksum)
                        put("is_directory", false)
                    })
                }
            }
        }
        val requestMessage = requestJson.toString()

        coroutineScope.launch {
            wsSession?.let { session ->
                try {
                    session.send(Frame.Text(requestMessage))
                    Log.d(tag, "Sent transfer request over WebSocket")
                } catch (e: Exception) {
                    Log.e(tag, "Failed to send request", e)
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "FAILED")
                }
            } ?: run {
                Log.e(tag, "WebSocket is not connected")
                _currentTransfer.value = _currentTransfer.value?.copy(status = "FAILED")
            }
        }
    }

    fun close() {
        activeJob?.cancel()
        stopHeartbeat()
        runCatching { client.close() }
        coroutineScope.cancel()
    }
        val transferId = UUID.randomUUID().toString()
        val totalSize = file.length()
        val checksum = calculateSHA256(file)

        dbHelper.insertOrUpdateTransfer(
            transferId, targetDeviceId, "OUTGOING", file.name,
            file.absolutePath, totalSize, checksum, "CONNECTING", 0.0, 0
        )

        _currentTransfer.value = TransferState(
            id = transferId,
            fileName = file.name,
            fileSize = totalSize,
            bytesTransferred = 0,
            progress = 0.0,
            speedMbps = 0.0,
            status = "CONNECTING"
        )

        // Use structured JSON builder to prevent injection via file names
        val requestJson = buildJsonObject {
            put("type", "TRANSFER_REQUEST")
            put("timestamp", System.currentTimeMillis())
            putJsonObject("payload") {
                put("transfer_id", transferId)
                put("sender_device_id", "phone_device")
                put("total_files", 1)
                put("total_size_bytes", totalSize)
                putJsonArray("files") {
                    add(buildJsonObject {
                        put("file_id", transferId)
                        put("file_name", file.name)
                        put("file_size", totalSize)
                        put("checksum_sha256", checksum)
                        put("is_directory", false)
                    })
                }
            }
        }
        val requestMessage = requestJson.toString()

        coroutineScope.launch {
            wsSession?.let { session ->
                try {
                    session.send(Frame.Text(requestMessage))
                    Log.d(tag, "Sent transfer request over WebSocket")
                } catch (e: Exception) {
                    Log.e(tag, "Failed to send request", e)
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "FAILED")
                }
            } ?: run {
                Log.e(tag, "WebSocket is not connected")
                _currentTransfer.value = _currentTransfer.value?.copy(status = "FAILED")
            }
        }
    }

    private fun startTcpSendStream(ip: String, port: Int, transferId: String, file: File) {
        activeJob = coroutineScope.launch(Dispatchers.IO) {
            var socket: Socket? = null
            var fis: FileInputStream? = null
            try {
                _currentTransfer.value = _currentTransfer.value?.copy(status = "TRANSFERRING")
                Log.d(tag, "Opening raw TCP socket connection to $ip:$port")
                socket = Socket(ip, port)
                val outputStream = socket.getOutputStream()

                // Send transfer_id as first 36 ASCII bytes so Desktop can look up filename metadata
                outputStream.write(transferId.toByteArray(Charsets.US_ASCII))
                outputStream.flush()

                fis = FileInputStream(file)

                val buffer = ByteArray(1024 * 1024) // 1 MB chunks
                var bytesRead: Int
                var chunkIndex = 0
                var totalBytesSent = 0L
                val fileSize = file.length()
                val startTime = System.currentTimeMillis()

                while (fis.read(buffer).also { bytesRead = it } != -1) {
                    // Check for cancel
                    if (!isActive) break

                    // Handle Pause
                    while (isPaused) {
                        delay(200)
                        if (!isActive) break
                    }

                    val md = MessageDigest.getInstance("SHA-256")
                    md.update(buffer, 0, bytesRead)
                    val chunkChecksum = md.digest()

                    // Binary Frame Header
                    // Chunk Index (4 bytes)
                    outputStream.write(intToByteArray(chunkIndex))
                    // Data Length (4 bytes)
                    outputStream.write(intToByteArray(bytesRead))
                    // Binary Data (N bytes)
                    outputStream.write(buffer, 0, bytesRead)
                    // Chunk Checksum (32 bytes)
                    outputStream.write(chunkChecksum)
                    outputStream.flush()

                    totalBytesSent += bytesRead
                    chunkIndex++

                    val elapsedSec = (System.currentTimeMillis() - startTime) / 1000.0
                    val speedMbps = if (elapsedSec > 0) (totalBytesSent * 8.0) / (elapsedSec * 1024 * 1024) else 0.0
                    val progress = totalBytesSent.toDouble() / fileSize

                    _currentTransfer.value = _currentTransfer.value?.copy(
                        bytesTransferred = totalBytesSent,
                        progress = progress,
                        speedMbps = speedMbps
                    )

                    dbHelper.insertOrUpdateTransfer(
                        transferId, null, "OUTGOING", file.name,
                        file.absolutePath, fileSize, null, "TRANSFERRING", progress, totalBytesSent
                    )
                }

                if (isActive) {
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "COMPLETED", progress = 1.0)
                    dbHelper.insertOrUpdateTransfer(
                        transferId, null, "OUTGOING", file.name,
                        file.absolutePath, fileSize, null, "COMPLETED", 1.0, fileSize
                    )
                    Log.d(tag, "TCP File Stream successfully finished")
                }
            } catch (e: Exception) {
                Log.e(tag, "Error during TCP transfer", e)
                _currentTransfer.value = _currentTransfer.value?.copy(status = "FAILED")
                dbHelper.insertOrUpdateTransfer(
                    transferId, null, "OUTGOING", file.name,
                    file.absolutePath, file.length(), null, "FAILED", 0.0, 0
                )
            } finally {
                fis?.close()
                socket?.close()
            }
        }
    }

    fun pauseTransfer() {
        isPaused = true
        _currentTransfer.value = _currentTransfer.value?.copy(status = "PAUSED")
        sendControlMessage("PAUSE")
    }

    fun resumeTransfer() {
        isPaused = false
        _currentTransfer.value = _currentTransfer.value?.copy(status = "TRANSFERRING")
        sendControlMessage("RESUME")
    }

    fun cancelTransfer() {
        activeJob?.cancel()
        _currentTransfer.value = _currentTransfer.value?.copy(status = "CANCELLED")
        sendControlMessage("CANCEL")
    }

    private fun sendControlMessage(action: String) {
        val transferId = _currentTransfer.value?.id ?: return
        val controlJson = buildJsonObject {
            put("type", "TRANSFER_CONTROL")
            put("timestamp", System.currentTimeMillis())
            putJsonObject("payload") {
                put("transfer_id", transferId)
                put("action", action)
            }
        }
        coroutineScope.launch {
            wsSession?.send(Frame.Text(controlJson.toString()))
        }
    }

    fun close() {
        activeJob?.cancel()
        runCatching { client.close() }
        coroutineScope.cancel()
    }

    private fun calculateSHA256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val fis = FileInputStream(file)
        val buffer = ByteArray(8192)
        var bytesRead: Int
        while (fis.read(buffer).also { bytesRead = it } != -1) {
            digest.update(buffer, 0, bytesRead)
        }
        fis.close()
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun intToByteArray(value: Int): ByteArray {
        return byteArrayOf(
            (value ushr 24).toByte(),
            (value ushr 16).toByte(),
            (value ushr 8).toByte(),
            value.toByte()
        )
    }
}

private val DispatchScope = CoroutineExceptionHandler { _, throwable ->
    Log.e("DeviceLinkClient", "Coroutine exception", throwable)
}
