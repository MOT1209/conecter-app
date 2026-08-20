package com.example.devicelink.network

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

data class DiscoveredDevice(
    val id: String,
    val name: String,
    val ipAddress: String,
    val port: Int
)

class DiscoveryManager(context: Context) {
    private val tag = "DiscoveryManager"
    private val serviceType = "_devicelink._tcp."

    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val _discoveredDevices = MutableStateFlow<List<DiscoveredDevice>>(emptyList())
    val discoveredDevices: StateFlow<List<DiscoveredDevice>> = _discoveredDevices

    private var discoveryListener: NsdManager.DiscoveryListener? = null

    fun startDiscovery() {
        if (discoveryListener != null) return

        discoveryListener = object : NsdManager.DiscoveryListener {
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                Log.e(tag, "Discovery start failed: Error code:$errorCode")
                stopDiscovery()
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {
                Log.e(tag, "Discovery stop failed: Error code:$errorCode")
                nsdManager.stopServiceDiscovery(this)
            }

            override fun onDiscoveryStarted(regType: String) {
                Log.d(tag, "Service discovery started")
            }

            override fun onDiscoveryStopped(regType: String) {
                Log.d(tag, "Discovery stopped")
                _discoveredDevices.value = emptyList()
            }

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                Log.d(tag, "Service found: $serviceInfo")
                if (serviceInfo.serviceType == serviceType || serviceInfo.serviceType == "$serviceType.") {
                    nsdManager.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                            Log.e(tag, "Resolve failed: Error code:$errorCode")
                        }

                        override fun onServiceResolved(resolvedServiceInfo: NsdServiceInfo) {
                            Log.d(tag, "Resolve Succeeded. $resolvedServiceInfo")
                            val hostAddress = resolvedServiceInfo.host.hostAddress ?: return
                            val port = resolvedServiceInfo.port
                            val deviceName = resolvedServiceInfo.serviceName

                            // In a real app we might get the ID from a TXT Record, fallback to name or generating from host
                            val deviceId = resolvedServiceInfo.attributes?.get("id")?.let { String(it) } 
                                ?: "dev_${deviceName.hashCode()}"

                            val device = DiscoveredDevice(
                                id = deviceId,
                                name = deviceName,
                                ipAddress = hostAddress,
                                port = port
                            )

                            val currentList = _discoveredDevices.value.toMutableList()
                            if (currentList.none { it.id == device.id }) {
                                currentList.add(device)
                                _discoveredDevices.value = currentList
                            }
                        }
                    })
                }
            }

            override fun onServiceLost(serviceInfo: NsdServiceInfo) {
                Log.d(tag, "service lost: $serviceInfo")
                val deviceName = serviceInfo.serviceName
                val currentList = _discoveredDevices.value.toMutableList()
                currentList.removeAll { it.name == deviceName }
                _discoveredDevices.value = currentList
            }
        }

        try {
            nsdManager.discoverServices(serviceType, NsdManager.PROTOCOL_DNS_SD, discoveryListener)
        } catch (e: Exception) {
            Log.e(tag, "Failed to start service discovery", e)
        }
    }

    fun stopDiscovery() {
        discoveryListener?.let {
            try {
                nsdManager.stopServiceDiscovery(it)
            } catch (e: Exception) {
                Log.e(tag, "Failed to stop service discovery", e)
            }
            discoveryListener = null
        }
    }

    fun restartDiscovery() {
        stopDiscovery()
        _discoveredDevices.value = emptyList()
        startDiscovery()
    }
}
