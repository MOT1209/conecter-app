package com.example.devicelink.network

/**
 * The session token issued by the desktop at AUTH_OK for the live control
 * connection. Shared between [DeviceLinkClient] (which owns the control channel)
 * and [TcpReceiver] (which must reject an inbound data stream whose preamble
 * token does not match the active session).
 */
object SessionRegistry {
    @Volatile
    var token: String? = null
}
