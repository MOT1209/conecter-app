package com.example.devicelink.network

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.util.Log
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean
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
    private val wifiManager =
        context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private val _discoveredDevices = MutableStateFlow<List<DiscoveredDevice>>(emptyList())
    val discoveredDevices: StateFlow<List<DiscoveredDevice>> = _discoveredDevices

    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private var multicastLock: WifiManager.MulticastLock? = null

    // NsdManager.resolveService rejects a concurrent call with
    // "listener already in use", so resolve one service at a time.
    private val resolveQueue = ConcurrentLinkedQueue<NsdServiceInfo>()
    private val resolving = AtomicBoolean(false)

    fun startDiscovery() {
        if (discoveryListener != null) return

        // mDNS packets are multicast; without this lock many devices silently
        // drop them and discovery never resolves anything.
        multicastLock = wifiManager.createMulticastLock("wasl-mdns").apply {
            setReferenceCounted(false)
            runCatching { acquire() }
        }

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
                    resolveQueue.offer(serviceInfo)
                    pumpResolveQueue()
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

    /** Resolve queued services one at a time — concurrent resolves crash NSD. */
    private fun pumpResolveQueue() {
        if (!resolving.compareAndSet(false, true)) return
        val next = resolveQueue.poll()
        if (next == null) { resolving.set(false); return }

        val listener = object : NsdManager.ResolveListener {
            override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                Log.e(tag, "Resolve failed: Error code:$errorCode")
                resolving.set(false)
                pumpResolveQueue()
            }

            override fun onServiceResolved(resolvedServiceInfo: NsdServiceInfo) {
                Log.d(tag, "Resolve Succeeded. $resolvedServiceInfo")
                val hostAddress = resolvedServiceInfo.host?.hostAddress
                if (hostAddress != null) {
                    val deviceName = resolvedServiceInfo.serviceName
                    val deviceId = resolvedServiceInfo.attributes?.get("id")?.let { String(it) }
                        ?: "dev_${deviceName.hashCode()}"
                    val device = DiscoveredDevice(deviceId, deviceName, hostAddress, resolvedServiceInfo.port)
                    val currentList = _discoveredDevices.value.toMutableList()
                    if (currentList.none { it.id == device.id }) {
                        currentList.add(device)
                        _discoveredDevices.value = currentList
                    }
                }
                resolving.set(false)
                pumpResolveQueue()
            }
        }
        try {
            nsdManager.resolveService(next, listener)
        } catch (e: Exception) {
            Log.e(tag, "resolveService threw", e)
            resolving.set(false)
            pumpResolveQueue()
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
        resolveQueue.clear()
        resolving.set(false)
        multicastLock?.let { runCatching { if (it.isHeld) it.release() } }
        multicastLock = null
    }

    fun restartDiscovery() {
        stopDiscovery()
        _discoveredDevices.value = emptyList()
        startDiscovery()
    }
}
