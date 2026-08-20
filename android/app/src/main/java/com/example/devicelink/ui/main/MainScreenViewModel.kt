package com.example.devicelink.ui.main

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.devicelink.data.db.DatabaseHelper
import com.example.devicelink.network.DeviceLinkClient
import com.example.devicelink.network.DiscoveredDevice
import com.example.devicelink.network.DiscoveryManager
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

    val discoveredDevices:       StateFlow<List<DiscoveredDevice>> = discoveryManager.discoveredDevices
    val currentTransfer:         StateFlow<TransferState?>         = linkClient.currentTransfer
    val isConnected:             StateFlow<Boolean>                = linkClient.isConnected
    val incomingTransfer:        StateFlow<TransferState?>         = tcpReceiver.incomingTransfer
    val lastReceivedClipboard:   StateFlow<String?>               = linkClient.lastReceivedClipboard
    val lastReceivedLink:        StateFlow<String?>               = linkClient.lastReceivedLink

    private val _history = MutableStateFlow<List<Map<String, Any>>>(emptyList())
    val history: StateFlow<List<Map<String, Any>>> = _history.asStateFlow()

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

    fun connectToDevice(device: DiscoveredDevice) {
        linkClient.connectToPC(device.ipAddress, device.port, device.id, device.name)
    }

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
