package com.example.devicelink.ui.main

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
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
import kotlinx.coroutines.launch
import java.io.File

class MainScreenViewModel(application: Application) : AndroidViewModel(application) {
    private val dbHelper        = DatabaseHelper(application)
    private val discoveryManager = DiscoveryManager(application)
    val linkClient               = DeviceLinkClient(application, dbHelper)
    private val tcpReceiver      = TcpReceiver(application, dbHelper)
    private val pairingStore     = PairingStore(application)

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

    val authError: StateFlow<String?> = linkClient.authError

    /** A file the desktop is offering; null when there is nothing to decide. */
    val pendingIncomingRequest: StateFlow<IncomingRequest?> = linkClient.pendingIncomingRequest

    fun respondToIncomingRequest(transferId: String, accept: Boolean) {
        linkClient.respondToIncomingRequest(transferId, accept)
        refreshHistory()
    }

    init {
        discoveryManager.startDiscovery()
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
    }

    /**
     * Connect to a discovered desktop. mDNS cannot be trusted to hand us the
     * certificate fingerprint, so we only connect to a device whose fingerprint
     * we already learned from its QR code.
     */
    fun connectToDevice(device: DiscoveredDevice) {
        val fingerprint = pairingStore.fingerprintFor(device.id, device.ipAddress)
        if (fingerprint == null) {
            _pairingRequired.value = device
            return
        }
        _pairingRequired.value = null
        linkClient.connectToPC(device.ipAddress, device.port, device.id, device.name, fingerprint)
    }

    /** Pair from a scanned QR code, then connect straight away. */
    fun pairFromQr(rawQrContent: String): Boolean {
        val payload = PairingStore.parse(rawQrContent) ?: return false
        pairingStore.save(payload)
        _pairingRequired.value = null
        linkClient.connectToPC(
            payload.ip,
            payload.control_port,
            payload.device_id,
            payload.device_name,
            payload.tls_fingerprint
        )
        return true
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

    fun pauseTransfer()     { linkClient.pauseTransfer();    refreshHistory() }
    fun resumeTransfer()    { linkClient.resumeTransfer();   refreshHistory() }
    fun cancelTransfer()    { linkClient.cancelTransfer();   refreshHistory() }
    fun restartDiscovery()  { discoveryManager.restartDiscovery() }

    fun refreshHistory() {
        viewModelScope.launch { _history.value = dbHelper.getTransferHistory() }
    }

    override fun onCleared() {
        super.onCleared()
        discoveryManager.stopDiscovery()
        tcpReceiver.stop()
        linkClient.close()
    }
}
