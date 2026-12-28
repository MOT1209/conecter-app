package com.alking.wasl.network

import android.content.Context
import android.util.Log
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * What the desktop encodes into its pairing QR code.
 *
 * [tlsFingerprint] is the whole point of the exchange: mDNS is unauthenticated,
 * so the fingerprint has to reach the phone over a channel an attacker on the
 * network cannot touch — the user pointing a camera at the screen.
 */
@Serializable
data class PairingPayload(
    @SerialName("v")  val version: Int = 2,
    @SerialName("ip") val ip: String,
    @SerialName("cp") val controlPort: Int = 50321,
    @SerialName("dp") val dataPort: Int = 50322,
    @SerialName("id") val deviceId: String,
    @SerialName("fp") val tlsFingerprint: String,
    /** Optional: the desktop's Ed25519 key. The certificate pin is the trust
     *  anchor, so the key does not need to travel in the QR. */
    @SerialName("pk") val publicKey: String? = null,
    @SerialName("n")  val deviceName: String = "الكمبيوتر",
    /** One-time code proving to the desktop that we saw its screen. Never stored. */
    @SerialName("pc") val pairingCode: String? = null,
)

/** The send target this pairing describes — the control channel binds to it. */
fun PairingPayload.toDiscoveredDevice(): DiscoveredDevice =
    DiscoveredDevice(deviceId, deviceName, ip, controlPort)

/**
 * Remembers which desktops this phone has paired with, and the certificate
 * fingerprint each one is pinned to.
 */
class PairingStore(context: Context) {

    private val prefs = context.getSharedPreferences("wasl_pairings", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }

    companion object {
        private const val TAG = "PairingStore"

        /** Parse the QR payload. Returns null for anything malformed or legacy. */
        fun parse(raw: String): PairingPayload? {
            val parser = Json { ignoreUnknownKeys = true }
            return runCatching { parser.decodeFromString<PairingPayload>(raw) }
                .onFailure { Log.w(TAG, "رمز QR غير صالح", it) }
                .getOrNull()
                ?.takeIf { it.tlsFingerprint.length == 64 && it.ip.isNotBlank() }
        }
    }

    fun save(payload: PairingPayload) {
        prefs.edit()
            .putString(key(payload.deviceId), json.encodeToString(payload.copy(pairingCode = null)))
            .putString(fingerprintByIpKey(payload.ip), payload.tlsFingerprint.lowercase())
            .apply()
        Log.d(TAG, "تم حفظ الاقتران مع ${payload.deviceName}")
    }

    fun get(deviceId: String): PairingPayload? =
        prefs.getString(key(deviceId), null)
            ?.let { runCatching { json.decodeFromString<PairingPayload>(it) }.getOrNull() }

    /**
     * Fingerprint to pin for a device found over mDNS. Looks the device up by id
     * first, then falls back to the address it was last paired at.
     */
    fun fingerprintFor(deviceId: String, ip: String): String? =
        get(deviceId)?.tlsFingerprint?.lowercase()
            ?: prefs.getString(fingerprintByIpKey(ip), null)

    fun all(): List<PairingPayload> =
        prefs.all.keys
            .filter { it.startsWith(DEVICE_PREFIX) }
            .mapNotNull { prefs.getString(it, null) }
            .mapNotNull { runCatching { json.decodeFromString<PairingPayload>(it) }.getOrNull() }

    fun forget(deviceId: String) {
        val payload = get(deviceId)
        prefs.edit().apply {
            remove(key(deviceId))
            payload?.let { remove(fingerprintByIpKey(it.ip)) }
        }.apply()
    }

    private fun key(deviceId: String) = "$DEVICE_PREFIX$deviceId"
    private fun fingerprintByIpKey(ip: String) = "fp_ip_$ip"
}

private const val DEVICE_PREFIX = "device_"
