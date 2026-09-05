package com.example.devicelink.ui.main

import android.app.Application
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.devicelink.TransferForegroundService
import com.example.devicelink.ui.util.copyUriToCache
import com.example.devicelink.update.AvailableUpdate
import com.example.devicelink.update.fetchLatestRelease
import com.example.devicelink.update.installDownloadedApk
import com.example.devicelink.update.startApkDownload
import kotlinx.coroutines.Dispatchers
import com.example.devicelink.data.SettingsRepository
import com.example.devicelink.data.db.DatabaseHelper
import com.example.devicelink.network.DeviceLinkClient
import com.example.devicelink.network.DiscoveredDevice
import com.example.devicelink.network.DiscoveryManager
import com.example.devicelink.network.IncomingRequest
import com.example.devicelink.network.PairingPayload
import com.example.devicelink.network.PairingStore
import com.example.devicelink.network.TcpReceiver
import com.example.devicelink.network.TransferState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import java.io.File

class MainScreenViewModel(application: Application) : AndroidViewModel(application) {
    private val dbHelper        = DatabaseHelper(application)
    private val discoveryManager = DiscoveryManager(application)
    val linkClient               = DeviceLinkClient(application, dbHelper)
    private val tcpReceiver      = TcpReceiver(application, dbHelper)
    private val pairingStore     = PairingStore(application)
    val settings                 = SettingsRepository(application)

    val discoveredDevices:       StateFlow<List<DiscoveredDevice>> = discoveryManager.discoveredDevices
    val currentTransfer:         StateFlow<TransferState?>         = linkClient.currentTransfer
    val isConnected:             StateFlow<Boolean>                = linkClient.isConnected
    val incomingTransfer:        StateFlow<TransferState?>         = tcpReceiver.incomingTransfer
    val lastReceivedClipboard:   StateFlow<String?>               = linkClient.lastReceivedClipboard
    val lastReceivedLink:        StateFlow<String?>               = linkClient.lastReceivedLink

    private val _history = MutableStateFlow<List<Map<String, Any>>>(emptyList())
    val history: StateFlow<List<Map<String, Any>>> = _history.asStateFlow()

    /** Set when a device cannot be connected to because it has not been paired. */
    private val _pairingRequired = MutableStateFlow<DiscoveredDevice?>(null)
    val pairingRequired: StateFlow<DiscoveredDevice?> = _pairingRequired.asStateFlow()

    /** The device the control channel is currently bound to — the send target. */
    private val _connectedDevice = MutableStateFlow<DiscoveredDevice?>(null)
    val connectedDevice: StateFlow<DiscoveredDevice?> = _connectedDevice.asStateFlow()

    /** One-shot user-facing messages (errors, confirmations) for a snackbar. */
    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    fun consumeMessage() { _message.value = null }

    val authError: StateFlow<String?> = linkClient.authError

    /** A file the desktop is offering; null when there is nothing to decide. */
    val pendingIncomingRequest: StateFlow<IncomingRequest?> = linkClient.pendingIncomingRequest

    fun respondToIncomingRequest(transferId: String, accept: Boolean) {
        linkClient.respondToIncomingRequest(transferId, accept)
        refreshHistory()
    }

    /** Turning auto-discovery off actually stops the mDNS browser. */
    fun setAutoDiscover(enabled: Boolean) {
        settings.setAutoDiscover(enabled)
        if (enabled) discoveryManager.startDiscovery() else discoveryManager.stopDiscovery()
    }

    /** The name the desktop shows for this phone; sent in AUTH_RESPONSE. */
    fun setDeviceName(name: String) {
        settings.setDeviceName(name)
        linkClient.setDeviceName(settings.deviceName.value)
        _message.value = "سيظهر الاسم الجديد عند إعادة الاتصال"
    }

    /** Directory incoming files land in — shown in settings. */
    fun downloadPath(): String =
        java.io.File(getApplication<Application>().getExternalFilesDir(null), "Wasl").absolutePath

    // ─── In-app update ───────────────────────────────────────────────────────

    private val _availableUpdate = MutableStateFlow<AvailableUpdate?>(null)
    val availableUpdate: StateFlow<AvailableUpdate?> = _availableUpdate.asStateFlow()

    /** Look for a newer published APK. Silent when already current or offline. */
    fun checkForUpdate(manual: Boolean = false) {
        viewModelScope.launch {
            val found = fetchLatestRelease()
            _availableUpdate.value = found
            if (manual && found == null) _message.value = "أنت على أحدث إصدار"
        }
    }

    /** Download the update; the system installer takes over when it lands. */
    fun downloadUpdate() {
        val update = _availableUpdate.value ?: return
        val app = getApplication<Application>()
        _message.value = "جارٍ تنزيل التحديث ${update.version}…"
        val id = startApkDownload(app, update)

        viewModelScope.launch(Dispatchers.IO) {
            val dm = app.getSystemService(Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
            // Poll until the download finishes, then hand it to the installer.
            while (true) {
                kotlinx.coroutines.delay(1000)
                val status = dm.query(android.app.DownloadManager.Query().setFilterById(id))
                    ?.use { c ->
                        if (!c.moveToFirst()) null
                        else c.getInt(c.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_STATUS))
                    } ?: break
                if (status == android.app.DownloadManager.STATUS_SUCCESSFUL) {
                    installDownloadedApk(app, update.version)
                    break
                }
                if (status == android.app.DownloadManager.STATUS_FAILED) {
                    _message.value = "فشل تنزيل التحديث"
                    break
                }
            }
        }
    }

    fun dismissUpdate() { _availableUpdate.value = null }

    init {
        checkForUpdate()
        if (settings.autoDiscover.value) discoveryManager.startDiscovery()
        linkClient.setDeviceName(settings.deviceName.value)
        tcpReceiver.start()
        refreshHistory()

        // Auto-refresh history when an incoming transfer completes
        viewModelScope.launch {
            tcpReceiver.incomingTransfer.collect { transfer ->
                if (transfer?.status == "COMPLETED" || transfer?.status == "FAILED") {
                    refreshHistory()
                }
            }
        }

        // Forget the send target as soon as the control channel drops, so the
        // send button reports "connect first" instead of failing silently.
        viewModelScope.launch {
            linkClient.isConnected.collect { connected ->
                if (!connected) _connectedDevice.value = null
            }
        }

        // Hold a foreground service while any transfer is in flight so the OS
        // does not kill the process (and the transfer) when backgrounded.
        val app = getApplication<Application>()
        val activeStates = setOf("CONNECTING", "TRANSFERRING", "PAUSED")
        viewModelScope.launch {
            combine(linkClient.currentTransfer, tcpReceiver.incomingTransfer) { a, b ->
                a?.status in activeStates || b?.status in activeStates
            }.collect { busy ->
                if (busy) TransferForegroundService.start(app, "نقل ملفات جارٍ")
                else TransferForegroundService.stop(app)
            }
        }
    }

    /**
     * Connect to a discovered desktop. mDNS cannot be trusted to hand us the
     * certificate fingerprint, so we only connect to a device whose fingerprint
     * we already learned from its QR code.
     */
    fun connectToDevice(device: DiscoveredDevice) {
        // Already linked to this device: reconnecting would tear down a healthy
        // session for nothing (and every teardown risks racing the new one).
        if (isConnected.value && _connectedDevice.value?.id == device.id) {
            _message.value = "متصل بالفعل بـ ${device.name}"
            return
        }

        val fingerprint = pairingStore.fingerprintFor(device.id, device.ipAddress)
        if (fingerprint == null) {
            _pairingRequired.value = device
            return
        }
        _pairingRequired.value = null
        _connectedDevice.value = device
        linkClient.connectToPC(device.ipAddress, device.port, device.id, device.name, fingerprint)
    }

    /** Pair from a scanned QR code, then connect straight away. */
    fun pairFromQr(rawQrContent: String): Boolean {
        val payload = PairingStore.parse(rawQrContent) ?: return false
        pairingStore.save(payload)
        _pairingRequired.value = null
        _connectedDevice.value = DiscoveredDevice(
            payload.deviceId, payload.deviceName, payload.ip, payload.controlPort
        )
        linkClient.connectToPC(
            payload.ip,
            payload.controlPort,
            payload.deviceId,
            payload.deviceName,
            payload.tlsFingerprint
        )
        return true
    }

    /**
     * Pair by typing the short code shown on the desktop. The desktop proves it
     * knows the code by returning an HMAC over our nonce and its own certificate
     * fingerprint, which is what lets us trust the certificate we just saw.
     */
    fun pairWithCode(ip: String, port: Int, code: String) {
        viewModelScope.launch {
            val result = linkClient.pairWithCode(ip, port, code)
            if (result == null) {
                _message.value = "فشل الاقتران — تأكد من الكود ومن أن الجهازين على نفس الشبكة"
                return@launch
            }
            pairingStore.save(result)
            _pairingRequired.value = null
            _connectedDevice.value =
                DiscoveredDevice(result.deviceId, result.deviceName, result.ip, result.controlPort)
            linkClient.connectToPC(
                result.ip, result.controlPort, result.deviceId, result.deviceName, result.tlsFingerprint
            )
            _message.value = "تم الاقتران مع ${result.deviceName}"
        }
    }

    fun pairedDevices(): List<PairingPayload> = pairingStore.all()

    fun forgetDevice(deviceId: String) = pairingStore.forget(deviceId)

    fun dismissPairingPrompt() { _pairingRequired.value = null }

    fun sendFileToPC(filePath: String, targetDeviceId: String, ip: String, port: Int) {
        val file = File(filePath)
        if (file.exists() && file.isFile) {
            linkClient.requestSendFile(file, ip, port, targetDeviceId)
            refreshHistory()
        }
    }

    /** Send a file the user picked with the system picker to the linked desktop. */
    fun sendPickedFile(uri: Uri) {
        val device = _connectedDevice.value
        if (device == null || !isConnected.value) {
            _message.value = "اتصل بجهاز أولًا قبل الإرسال"
            return
        }
        viewModelScope.launch(Dispatchers.IO) {
            val file = copyUriToCache(getApplication(), uri)
            if (file == null) {
                _message.value = "تعذّر قراءة الملف المختار"
                return@launch
            }
            linkClient.requestSendFile(file, device.ipAddress, device.port, device.id)
            refreshHistory()
        }
    }

    /** Push whatever text is on this phone's clipboard to the desktop. */
    fun syncClipboard() {
        if (!settings.clipboardSync.value) {
            _message.value = "مزامنة الحافظة معطّلة في الإعدادات"
            return
        }
        if (!isConnected.value) { _message.value = "اتصل بجهاز أولًا"; return }
        val cm = getApplication<Application>()
            .getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val text = cm?.primaryClip?.takeIf { it.itemCount > 0 }
            ?.getItemAt(0)?.coerceToText(getApplication())?.toString().orEmpty()
        if (text.isBlank()) { _message.value = "الحافظة فارغة"; return }
        linkClient.sendClipboardSync(text)
        _message.value = "تمت مزامنة الحافظة"
    }

    /** Share a link with the desktop; it opens there. */
    fun shareLink(url: String) {
        if (!isConnected.value) { _message.value = "اتصل بجهاز أولًا"; return }
        val trimmed = url.trim()
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            _message.value = "الرابط غير صالح — يجب أن يبدأ بـ http:// أو https://"
            return
        }
        linkClient.sendLinkShare(trimmed)
        _message.value = "تمت مشاركة الرابط"
    }

    fun pauseTransfer()     { linkClient.pauseTransfer();    refreshHistory() }
    fun resumeTransfer()    { linkClient.resumeTransfer();   refreshHistory() }
    fun cancelTransfer()    { linkClient.cancelTransfer();   refreshHistory() }
    fun restartDiscovery()  { discoveryManager.restartDiscovery() }

    fun refreshHistory() {
        viewModelScope.launch { _history.value = dbHelper.getTransferHistory() }
    }

    /** Actually delete the transfer log — the old wiring only re-read it. */
    fun clearHistory() {
        viewModelScope.launch {
            dbHelper.clearTransfers()
            _history.value = dbHelper.getTransferHistory()
        }
    }

    override fun onCleared() {
        super.onCleared()
        discoveryManager.stopDiscovery()
        tcpReceiver.stop()
        linkClient.close()
        TransferForegroundService.stop(getApplication())
    }
}
