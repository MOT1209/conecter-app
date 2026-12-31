package com.alking.wasl.network

import android.content.Context
import android.util.Log
import com.alking.wasl.data.db.DatabaseHelper
import io.ktor.client.*
import io.ktor.client.engine.okhttp.OkHttp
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
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import javax.net.ssl.SSLSocket
import java.util.UUID
import kotlinx.coroutines.Job

/** A file the desktop is offering to send us. */
data class IncomingRequest(
    val transferId: String,
    val fileName: String,
    val fileSize: Long,
    val deviceName: String,
    /** Whole-file SHA-256 from the offer, verified once the file is received. */
    val checksumSha256: String = ""
)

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

internal val pendingTransferNames = java.util.concurrent.ConcurrentHashMap<String, String>()

/** Data-channel port on the desktop. */
private const val TCP_PORT = WaslPorts.DATA

/**
 * Progress is persisted at most this often. Writing SQLite once per 1 MB chunk
 * capped throughput at roughly 5 MB/s and wore down flash storage for no gain —
 * the UI reads from the in-memory StateFlow, which still updates every chunk.
 */
private const val DB_FLUSH_INTERVAL_MS = 500L
/** The last bytes may still be on their way when the sender finishes writing. */
private const val RECEIPT_TIMEOUT_MS = 120_000

/** Progress jump that forces a persist even inside the interval. */
private const val DB_FLUSH_DELTA = 0.10

class WaslClient(
    private val context: Context,
    private val dbHelper: DatabaseHelper
) {
    private val tag = "WaslClient"

    /**
     * SHA-256 of the desktop's TLS certificate, taken from the pairing QR code.
     * Without it we refuse to connect at all — an unpinned TLS session against a
     * self-signed certificate would accept any impostor on the network.
     */
    @Volatile private var pinnedFingerprint: String? = null

    /** Session token issued by the desktop at AUTH_OK; every command carries it. */
    @Volatile private var sessionToken: String? = null

    /** Desktop's Ed25519 public key, verified during the last handshake. */
    @Volatile private var verifiedServerKey: String? = null

    /**
     * Bumped on every [connectToPC]. A connection coroutine only touches shared
     * state while it is still the current one: closing the old client makes its
     * coroutine run `finally` *after* a newer connection may already have
     * authenticated, and without this guard it wiped the new session's token and
     * stopped its heartbeat — which broke transfers in both directions.
     */
    private val connectionEpoch = java.util.concurrent.atomic.AtomicInteger(0)

    private var client: HttpClient? = null

    private fun buildClient(fingerprint: String): HttpClient = HttpClient(OkHttp) {
        install(WebSockets) {
            contentConverter = KotlinxWebsocketSerializationConverter(Json)
        }
        engine {
            config {
                sslSocketFactory(
                    SecureChannel.pinnedSocketFactory(fingerprint),
                    SecureChannel.pinnedTrustManager(fingerprint)
                )
                // The certificate is pinned by fingerprint, not by hostname, and
                // it is issued for an IP that changes with the network.
                hostnameVerifier { _, _ -> true }
            }
        }
    }

    /** Store the fingerprint scanned from the desktop's QR code. */
    fun setPinnedFingerprint(fingerprint: String) {
        pinnedFingerprint = fingerprint.lowercase()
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

    private val _authError = MutableStateFlow<String?>(null)
    val authError: StateFlow<String?> = _authError

    /** An inbound file offer waiting for the user to accept or reject it. */
    private val _pendingIncomingRequest = MutableStateFlow<IncomingRequest?>(null)
    val pendingIncomingRequest: StateFlow<IncomingRequest?> = _pendingIncomingRequest

    /**
     * Stable per-install device id. Computed once and persisted: ANDROID_ID can
     * be null, and the old code generated a fresh random id on every call, so
     * heartbeats could carry a different id than the authenticated session.
     */
    private val cachedDeviceId: String by lazy {
        val prefs = context.getSharedPreferences("wasl_identity", Context.MODE_PRIVATE)
        prefs.getString("device_id", null) ?: run {
            val androidId = android.provider.Settings.Secure.getString(
                context.contentResolver,
                android.provider.Settings.Secure.ANDROID_ID
            )?.takeIf { it.isNotBlank() && it != "9774d56d682e549c" }
            val id = "android_${(androidId ?: UUID.randomUUID().toString().replace("-", "")).take(8)}"
            prefs.edit().putString("device_id", id).apply()
            id
        }
    }

    private fun getDeviceId(): String = cachedDeviceId

    /**
     * Connect to the desktop over TLS and authenticate with Ed25519 before
     * sending anything else. [fingerprint] comes from the pairing QR code.
     */
    /** Connect using a pairing — its fields always travel together. */
    fun connectToPC(payload: PairingPayload) = connectToPC(
        payload.ip, payload.controlPort, payload.deviceId, payload.deviceName, payload.tlsFingerprint,
        payload.pairingCode
    )

    fun connectToPC(
        ip: String,
        port: Int,
        deviceId: String,
        deviceName: String,
        fingerprint: String? = null,
        pairingCode: String? = null
    ) {
        _authError.value = null // so the same error is reported again if it recurs
        fingerprint?.let { setPinnedFingerprint(it) }
        val pin = pinnedFingerprint
        if (pin.isNullOrBlank()) {
            Log.e(tag, "لا يمكن الاتصال بدون بصمة شهادة — أعد المسح الضوئي للرمز")
            _authError.value = "أعد إقران الجهاز عبر رمز QR"
            _isConnected.value = false
            return
        }

        val myEpoch = connectionEpoch.incrementAndGet()

        coroutineScope.launch {
            val httpClient = buildClient(pin).also {
                client?.let { old -> runCatching { old.close() } }
                client = it
            }
            // True only while this coroutine owns the live connection.
            fun current() = connectionEpoch.get() == myEpoch

            try {
                Log.d(tag, "Connecting to wss://$ip:$port")
                httpClient.wss(host = ip, port = port, path = "/control") {
                    if (!current()) return@wss
                    wsSession = this

                    // ── Authenticate before the connection counts as usable ──
                    if (!performHandshake(this, ip, pin, pairingCode)) {
                        Log.e(tag, "فشلت المصادقة مع الكمبيوتر")
                        if (current()) _isConnected.value = false
                        return@wss
                    }
                    if (!current()) return@wss

                    _isConnected.value = true
                    _authError.value = null
                    dbHelper.insertDevice(deviceId, deviceName, "WINDOWS", verifiedServerKey ?: "", isTrusted = false)
                    Log.d(tag, "Authenticated WebSocket connection established")

                    startHeartbeat()

                    for (frame in incoming) {
                        if (frame is Frame.Text) {
                            handleIncomingControlMessage(frame.readText(), ip)
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e(tag, "WebSocket connection failed", e)
                if (current()) {
                    _authError.value = e.message
                    _isConnected.value = false
                }
            } finally {
                // A superseded connection must not clear the newer one's state.
                if (current()) {
                    _isConnected.value = false
                    wsSession = null
                    sessionToken = null
                    SessionRegistry.token = null
                    stopHeartbeat()
                }
            }
        }
    }

    /**
     * Answer the desktop's AUTH_CHALLENGE by signing "<challenge>:<device_id>"
     * with our Ed25519 key. Binding the device id into the signed payload stops
     * a captured signature being replayed under a different identity.
     */
    private suspend fun performHandshake(
        session: DefaultClientWebSocketSession,
        ip: String,
        pin: String,
        pairingCode: String?
    ): Boolean {
        val challengeFrame = withTimeoutOrNull(10_000) {
            session.incoming.receive()
        } as? Frame.Text ?: return false

        val challengeJson = runCatching {
            Json.parseToJsonElement(challengeFrame.readText()).jsonObject
        }.getOrNull() ?: return false

        if (challengeJson["type"]?.jsonPrimitive?.content != "AUTH_CHALLENGE") return false
        val challenge = challengeJson["challenge"]?.jsonPrimitive?.content ?: return false

        // ── Authenticate the desktop back to us ──────────────────────────────
        // The TLS certificate is already pinned from the QR code; on top of that
        // the desktop must prove possession of its Ed25519 key by signing the
        // challenge, and that key is trust-on-first-use pinned per fingerprint.
        val serverKey = challengeJson["server_public_key"]?.jsonPrimitive?.contentOrNull
        val serverSig = challengeJson["server_signature"]?.jsonPrimitive?.contentOrNull
        if (serverKey.isNullOrBlank() || serverSig.isNullOrBlank() ||
            !SecureChannel.verify(serverKey, challenge.toByteArray(), serverSig)
        ) {
            Log.e(tag, "الكمبيوتر لم يثبت هويته بتوقيع صالح")
            _authError.value = "تعذّر التحقق من هوية الكمبيوتر"
            return false
        }
        verifiedServerKey = serverKey
        val fp = pinnedFingerprint
        if (fp != null) {
            val prefs = context.getSharedPreferences("wasl_identity", Context.MODE_PRIVATE)
            val known = prefs.getString("server_key_$fp", null)
            if (known == null) {
                prefs.edit().putString("server_key_$fp", serverKey).apply()
            } else if (known != serverKey) {
                Log.e(tag, "مفتاح الكمبيوتر تغيّر لنفس الشهادة — احتمال انتحال")
                _authError.value = "تغيّر مفتاح الكمبيوتر — أعد الإقران"
                return false
            }
        }

        val deviceId = getDeviceId()
        val publicKey = SecureChannel.publicKeyHex(context)
        val signature = SecureChannel.sign(context, "$challenge:$deviceId".toByteArray())

        val response = buildJsonObject {
            put("type", "AUTH_RESPONSE")
            put("device_id", deviceId)
            put("device_name", sanitizedDeviceName())
            put("platform", "Android")
            put("public_key", publicKey)
            put("signature", signature)
            // Only when freshly paired: later connections are recognised by key.
            if (pairingCode != null) {
                put("pairing_proof", SecureChannel.phonePairingProof(
                    pairingCode, challenge, deviceId, publicKey, pin
                ))
            }
            put("tcp_port", TCP_PORT)
            // Lets the desktop pin our inbound data channel in the other direction.
            put("data_fingerprint", LocalTlsServer.fingerprint(context))
        }
        session.send(Frame.Text(response.toString()))

        val replyFrame = withTimeoutOrNull(10_000) {
            session.incoming.receive()
        } as? Frame.Text ?: return false

        val reply = runCatching {
            Json.parseToJsonElement(replyFrame.readText()).jsonObject
        }.getOrNull() ?: return false

        if (reply["type"]?.jsonPrimitive?.content != "AUTH_OK") {
            _authError.value =
                if (reply["reason"]?.jsonPrimitive?.contentOrNull == "PAIRING_REQUIRED")
                    "هذا الهاتف غير مقترن بالكمبيوتر — امسح رمز QR من جديد"
                else "رفض الكمبيوتر هوية هذا الجهاز"
            return false
        }

        sessionToken = reply["session_token"]?.jsonPrimitive?.content
        SessionRegistry.token = sessionToken
        Log.d(tag, "Authenticated with $ip")
        return sessionToken != null
    }

    /** User-chosen display name; falls back to the model. */
    @Volatile private var displayName: String = android.os.Build.MODEL ?: "Android"

    fun setDeviceName(name: String) {
        displayName = name.ifBlank { android.os.Build.MODEL ?: "Android" }
    }

    /** Display name with the characters that would break the JSON frame removed. */
    private fun sanitizedDeviceName(): String =
        displayName.filterNot { it == '\\' || it == '"' || it == '\n' || it == '\r' }

    private fun handleIncomingControlMessage(messageText: String, serverIp: String) {
        Log.d(tag, "Received control message: $messageText")
        try {
            val json = Json.parseToJsonElement(messageText)
            val type = json.jsonObject["type"]?.jsonPrimitive?.contentOrNull
            val payload = json.jsonObject["payload"]?.jsonObject

            if (type == "TRANSFER_REQUEST" && payload != null) {
                // The desktop wants to send us a file. Nothing is accepted until
                // the user says so in the UI; a request that is never answered
                // simply expires with the file never touching storage.
                val transferId = payload["transfer_id"]?.jsonPrimitive?.content ?: return
                val file = payload["files"]?.jsonArray?.firstOrNull()?.jsonObject
                val fileName = file?.get("file_name")?.jsonPrimitive?.content ?: "ملف"
                val fileSize = file?.get("file_size")?.jsonPrimitive?.content?.toLongOrNull() ?: 0L
                val checksum = file?.get("checksum_sha256")?.jsonPrimitive?.content ?: ""
                val senderName = payload["sender_device_name"]?.jsonPrimitive?.content ?: "الكمبيوتر"

                _pendingIncomingRequest.value = IncomingRequest(
                    transferId = transferId,
                    fileName = fileName,
                    fileSize = fileSize,
                    deviceName = senderName,
                    checksumSha256 = checksum
                )
                scheduleOfferTimeout(transferId)
            } else if (type == "TRANSFER_RESPONSE" && payload != null) {
                val accepted = payload["accepted"]?.jsonPrimitive?.booleanOrNull ?: false
                val transferId = payload["transfer_id"]?.jsonPrimitive?.contentOrNull ?: ""
                if (accepted) {
                    Log.d(tag, "Transfer accepted, starting TCP Stream...")
                    val transferDetails = dbHelper.getTransferHistory().find { it["id"] == transferId }
                    if (transferDetails != null) {
                        val filePath = transferDetails["file_path"] as String
                        // Computers up to 0.5.1 send no receipt.
                        val confirms = payload["confirms"]?.jsonPrimitive?.booleanOrNull ?: false
                        startTcpSendStream(serverIp, TCP_PORT, transferId, File(filePath), confirms)
                    }
                } else {
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "REJECTED")
                }
            } else if (type == "TRANSFER_CONTROL" && payload != null) {
                val action = payload["action"]?.jsonPrimitive?.contentOrNull
                if (action == "PAUSE") {
                    isPaused = true
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "PAUSED")
                } else if (action == "RESUME") {
                    isPaused = false
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "TRANSFERRING")
                } else if (action == "CANCEL") {
                    isPaused = false
                    activeJob?.cancel()
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "CANCELLED")
                }
            } else if (type == "HEARTBEAT_ACK") {
                Log.d(tag, "Heartbeat acknowledged")
            } else if (type == "SESSION_INVALID") {
                // The desktop dropped our session (expired, or the device was
                // untrusted while connected). Reconnecting re-runs the handshake.
                Log.w(tag, "الجلسة لم تعد صالحة — يلزم إعادة الاتصال")
                sessionToken = null
                SessionRegistry.token = null
                _authError.value = "انتهت صلاحية الجلسة — أعد الاتصال بالكمبيوتر"
                _isConnected.value = false
            } else if (type == "AUTH_FAILED") {
                Log.e(tag, "رفض الكمبيوتر هوية هذا الجهاز")
                _authError.value = "رفض الكمبيوتر هذا الجهاز — تحقق من الإقران"
                _isConnected.value = false
            } else if (type == "CLIPBOARD_SYNC") {
                val content = payload?.get("content")?.jsonPrimitive?.contentOrNull ?: ""
                Log.d(tag, "Clipboard received: ${content.take(50)}...")
                _lastReceivedClipboard.value = content
            } else if (type == "LINK_SHARE") {
                val url = payload?.get("url")?.jsonPrimitive?.contentOrNull ?: ""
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
                        put("session_token", sessionToken ?: "")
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
            put("session_token", sessionToken ?: "")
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
            put("session_token", sessionToken ?: "")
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

    /**
     * Ask the desktop to accept [file].
     *
     * Hashing a multi-gigabyte file and the SQLite write both block, so the
     * whole body runs on [Dispatchers.IO]; callers only need to be in a
     * coroutine. Previously the SHA-256 loop ran on the caller's thread, which
     * is the main thread when the user taps "send".
     */
    suspend fun requestSendFile(file: File, ip: String, port: Int, targetDeviceId: String) {
        withContext(Dispatchers.IO) {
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
                put("session_token", sessionToken ?: "")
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
            pendingTransferNames[transferId] = file.name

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
    }

    /**
     * Pair using the code shown on the desktop, for users who cannot scan
     * the QR. The code never leaves this device: we send a random nonce, and the
     * desktop answers with an HMAC over it and its own cert fingerprint. Only a
     * peer that knows the code can produce that value, and because the
     * fingerprint we saw is inside the HMAC, a man in the middle presenting a
     * different certificate cannot match it.
     *
     * Returns the pairing payload to persist, or null when verification fails.
     */
    suspend fun pairWithCode(ip: String, port: Int, code: String): PairingPayload? =
        withContext(Dispatchers.IO) {
            val trust = SecureChannel.CapturingTrustManager()
            val http = HttpClient(OkHttp) {
                install(WebSockets)
                engine {
                    config {
                        sslSocketFactory(SecureChannel.capturingSocketFactory(trust), trust)
                        hostnameVerifier { _, _ -> true }
                    }
                }
            }

            try {
                val nonce = ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }
                    .joinToString("") { "%02x".format(it) }
                var payload: PairingPayload? = null

                http.wss(host = ip, port = port, path = "/control") {
                    // The desktop opens with AUTH_CHALLENGE; ignore it, we are
                    // pairing rather than authenticating yet.
                    withTimeoutOrNull(10_000) { incoming.receive() }

                    send(Frame.Text(buildJsonObject {
                        put("type", "PAIR_CODE_VERIFY")
                        put("nonce", nonce)
                    }.toString()))

                    val replyFrame = withTimeoutOrNull(10_000) { incoming.receive() } as? Frame.Text
                        ?: return@wss
                    val reply = runCatching {
                        Json.parseToJsonElement(replyFrame.readText()).jsonObject
                    }.getOrNull() ?: return@wss

                    if (reply["type"]?.jsonPrimitive?.contentOrNull != "PAIR_CODE_PROOF") {
                        Log.e(tag, "الكمبيوتر رفض الاقتران بالكود: ${reply["error"]?.jsonPrimitive?.contentOrNull}")
                        return@wss
                    }

                    val seen = trust.seenFingerprint ?: return@wss
                    val proof = reply["hmac"]?.jsonPrimitive?.contentOrNull ?: return@wss
                    val expected = SecureChannel.desktopPairingProof(code, nonce, seen)
                    if (!SecureChannel.constantTimeEqualsHex(proof.lowercase(), expected)) {
                        Log.e(tag, "[SECURITY] إثبات الكود غير مطابق — رُفض الاقتران")
                        return@wss
                    }

                    payload = PairingPayload(
                        ip = ip,
                        controlPort = port,
                        dataPort = reply["data_port"]?.jsonPrimitive?.content?.toIntOrNull() ?: TCP_PORT,
                        deviceId = reply["device_id"]?.jsonPrimitive?.contentOrNull ?: "win_pc",
                        tlsFingerprint = seen,
                        deviceName = reply["device_name"]?.jsonPrimitive?.contentOrNull ?: "الكمبيوتر",
                        pairingCode = code
                    )
                }
                payload
            } catch (e: Exception) {
                Log.e(tag, "فشل الاقتران بالكود", e)
                null
            } finally {
                runCatching { http.close() }
            }
        }

    fun close() {
        activeJob?.cancel()
        stopHeartbeat()
        runCatching { client?.close() }
        client = null
        sessionToken = null
        SessionRegistry.token = null
        coroutineScope.cancel()
    }

    private fun startTcpSendStream(
        ip: String, port: Int, transferId: String, file: File, confirms: Boolean,
    ) {
        val pin = pinnedFingerprint
        val token = sessionToken
        if (pin.isNullOrBlank() || token.isNullOrBlank()) {
            Log.e(tag, "لا يمكن فتح قناة البيانات بدون جلسة موثوقة")
            _currentTransfer.value = _currentTransfer.value?.copy(status = "FAILED")
            return
        }

        // A pause left over from an earlier transfer must not hold this one.
        isPaused = false
        activeJob = coroutineScope.launch(Dispatchers.IO) {
            var socket: SSLSocket? = null
            var fis: FileInputStream? = null
            try {
                _currentTransfer.value = _currentTransfer.value?.copy(status = "TRANSFERRING")
                Log.d(tag, "Opening pinned TLS data channel to $ip:$port")
                socket = SecureChannel.connectPinned(ip, port, pin)
                // Buffered: the four unbuffered writes per chunk (two of them
                // 4 bytes) each became their own TLS record, which was mostly
                // framing overhead.
                val outputStream = java.io.BufferedOutputStream(socket.outputStream, 64 * 1024)

                // Preamble: transfer_id (36 bytes) + session token (36 bytes).
                // The desktop refuses the stream unless both match a transfer the
                // user approved on this same session.
                outputStream.write(transferId.toByteArray(Charsets.US_ASCII))
                outputStream.write(token.toByteArray(Charsets.US_ASCII))
                outputStream.flush()

                fis = FileInputStream(file)

                val buffer = ByteArray(1024 * 1024) // 1 MB chunks
                // One digest instance, reset per chunk, instead of allocating a
                // new SHA-256 for every megabyte.
                val chunkDigest = MessageDigest.getInstance("SHA-256")
                var bytesRead: Int
                var chunkIndex = 0
                var totalBytesSent = 0L
                val fileSize = file.length()
                val startTime = System.currentTimeMillis()

                // Throttle DB writes; the UI still updates from the StateFlow.
                var lastFlushAt = 0L
                var lastFlushProgress = 0.0

                while (fis.read(buffer).also { bytesRead = it } != -1) {
                    // Check for cancel
                    if (!isActive) break

                    // Handle Pause
                    while (isPaused) {
                        delay(200)
                        if (!isActive) break
                    }

                    chunkDigest.reset()
                    chunkDigest.update(buffer, 0, bytesRead)
                    val chunkChecksum = chunkDigest.digest()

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

                    val now = System.currentTimeMillis()
                    val elapsedSec = (now - startTime) / 1000.0
                    // Megabytes/sec — both UIs label this field "MB/s".
                    val speedMbps = if (elapsedSec > 0) totalBytesSent / (elapsedSec * 1024 * 1024) else 0.0
                    val progress = totalBytesSent.toDouble() / fileSize

                    _currentTransfer.value = _currentTransfer.value?.copy(
                        bytesTransferred = totalBytesSent,
                        progress = progress,
                        speedMbps = speedMbps
                    )

                    val due = now - lastFlushAt >= DB_FLUSH_INTERVAL_MS
                    val jumped = progress - lastFlushProgress >= DB_FLUSH_DELTA
                    if (due || jumped) {
                        lastFlushAt = now
                        lastFlushProgress = progress
                        dbHelper.insertOrUpdateTransfer(
                            transferId, null, "OUTGOING", file.name,
                            file.absolutePath, fileSize, null, "TRANSFERRING", progress, totalBytesSent
                        )
                    }
                }

                // Done only once the computer says it saved the file.
                if (isActive && confirms) {
                    socket.soTimeout = RECEIPT_TIMEOUT_MS
                    if (socket.inputStream.read() != RECEIPT_SAVED) {
                        throw java.io.IOException("the computer did not confirm the file")
                    }
                }

                if (isActive) {
                    _currentTransfer.value = _currentTransfer.value?.copy(status = "COMPLETED", progress = 1.0)
                    dbHelper.insertOrUpdateTransfer(
                        transferId, null, "OUTGOING", file.name,
                        file.absolutePath, fileSize, null, "COMPLETED", 1.0, fileSize
                    )
                    Log.d(tag, "TLS file stream successfully finished")
                }
            } catch (e: Exception) {
                Log.e(tag, "Error during TLS transfer", e)
                _currentTransfer.value = _currentTransfer.value?.copy(status = "FAILED")
                dbHelper.insertOrUpdateTransfer(
                    transferId, null, "OUTGOING", file.name,
                    file.absolutePath, file.length(), null, "FAILED", 0.0, 0
                )
            } finally {
                runCatching { fis?.close() }
                runCatching { socket?.close() }
            }
        }
    }

    /**
     * Answer an inbound file offer. Only an accepted transfer id is registered
     * with the receiver, so a rejected (or ignored) offer can never write a file.
     */
    /**
     * A file offer left unanswered is a rejection: the desktop stops waiting
     * after 30s, so auto-reject here too instead of leaving the dialog up.
     */
    private fun scheduleOfferTimeout(transferId: String) {
        coroutineScope.launch {
            delay(30_000)
            if (_pendingIncomingRequest.value?.transferId == transferId) {
                Log.d(tag, "Offer $transferId timed out — auto-rejecting")
                respondToIncomingRequest(transferId, false)
            }
        }
    }

    fun respondToIncomingRequest(transferId: String, accept: Boolean) {
        val request = _pendingIncomingRequest.value
        if (request?.transferId != transferId) return
        _pendingIncomingRequest.value = null

        if (accept) {
            approvedIncomingTransfers[transferId] =
                ApprovedIncoming(request.fileName, request.fileSize, request.checksumSha256)
        }

        val response = buildJsonObject {
            put("type", "TRANSFER_RESPONSE")
            put("session_token", sessionToken ?: "")
            put("timestamp", System.currentTimeMillis())
            putJsonObject("payload") {
                put("transfer_id", transferId)
                put("accepted", accept)
                put("confirms", true)
                put("bytes_received", 0)
            }
        }
        coroutineScope.launch {
            runCatching { wsSession?.send(Frame.Text(response.toString())) }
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
        isPaused = false
        activeJob?.cancel()
        _currentTransfer.value = _currentTransfer.value?.copy(status = "CANCELLED")
        sendControlMessage("CANCEL")
    }

    private fun sendControlMessage(action: String) {
        val transferId = _currentTransfer.value?.id ?: return
        val controlJson = buildJsonObject {
            put("type", "TRANSFER_CONTROL")
            put("session_token", sessionToken ?: "")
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
