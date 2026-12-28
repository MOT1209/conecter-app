package com.alking.wasl.network

import android.content.Context
import android.util.Log
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import java.io.File
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.X509TrustManager

/**
 * Transport security for the link to the desktop.
 *
 * The desktop uses a self-signed certificate, so there is no CA to validate
 * against. Instead the certificate's SHA-256 fingerprint travels out of band
 * inside the pairing QR code, and this class pins it: any certificate whose
 * fingerprint differs is rejected, which closes the man-in-the-middle hole that
 * plaintext ws:// left wide open on shared Wi-Fi.
 */
object SecureChannel {

    private const val TAG = "SecureChannel"
    private const val KEY_FILE = "identity_ed25519.key"

    // ─── Certificate pinning ─────────────────────────────────────────────────

    /**
     * Trust manager that accepts exactly one certificate: the one whose SHA-256
     * matches [expectedFingerprint] (lowercase hex, no separators).
     */
    class PinnedTrustManager(private val expectedFingerprint: String) : X509TrustManager {

        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
            val leaf = chain?.firstOrNull()
                ?: throw java.security.cert.CertificateException("الخادم لم يقدّم أي شهادة")

            val actual = sha256Hex(leaf.encoded)
            if (!constantTimeEquals(actual, expectedFingerprint.lowercase())) {
                throw java.security.cert.CertificateException(
                    "بصمة الشهادة غير مطابقة — قد يكون هناك تنصّت على الشبكة"
                )
            }
        }

        // We never act as a TLS server, so no client chain is ever presented.
        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
            throw java.security.cert.CertificateException("غير مدعوم")
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }

    /** Build an [SSLSocketFactory] that trusts only the pinned certificate. */
    fun pinnedSocketFactory(fingerprint: String): SSLSocketFactory {
        val trustManager = PinnedTrustManager(fingerprint)
        // "TLS" negotiates the best available version (1.3 on API 29+), instead
        // of pinning the protocol to 1.2.
        val context = SSLContext.getInstance("TLS")
        context.init(null, arrayOf(trustManager), SecureRandom())
        return context.socketFactory
    }

    /**
     * Trust manager for the **code-pairing handshake only**: it records the
     * certificate the peer presents instead of validating it. On its own this
     * trusts nothing — the certificate is only accepted afterwards, once the
     * peer proves it knows the pairing code via an HMAC that covers this exact
     * fingerprint. A man in the middle would be recorded here and then rejected.
     */
    class CapturingTrustManager : X509TrustManager {
        @Volatile var seenFingerprint: String? = null
            private set

        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
            val leaf = chain?.firstOrNull()
                ?: throw java.security.cert.CertificateException("الخادم لم يقدّم أي شهادة")
            seenFingerprint = sha256Hex(leaf.encoded)
        }

        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
            throw java.security.cert.CertificateException("غير مدعوم")
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }

    /** Socket factory paired with [CapturingTrustManager] for code pairing. */
    fun capturingSocketFactory(trustManager: CapturingTrustManager): SSLSocketFactory {
        val context = SSLContext.getInstance("TLS")
        context.init(null, arrayOf(trustManager), SecureRandom())
        return context.socketFactory
    }

    /** What the desktop must return to prove it knows [code]; see security.rs. */
    fun desktopPairingProof(code: String, nonce: String, fingerprint: String): String =
        hmacSha256Hex(code, "wasl-pair-desktop:$nonce:$fingerprint".toByteArray())

    /** Our proof to the desktop, bound to this handshake and to our identity. */
    fun phonePairingProof(
        code: String,
        challenge: String,
        deviceId: String,
        publicKey: String,
        fingerprint: String,
    ): String = hmacSha256Hex(
        code, "wasl-pair-phone:$challenge:$deviceId:$publicKey:$fingerprint".toByteArray()
    )

    /** HMAC-SHA256 keyed by the pairing code, lowercase hex. */
    fun hmacSha256Hex(key: String, message: ByteArray): String {
        val mac = javax.crypto.Mac.getInstance("HmacSHA256")
        mac.init(javax.crypto.spec.SecretKeySpec(key.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(message).toHex()
    }

    /** Compare two hex strings without leaking where they differ. */
    fun constantTimeEqualsHex(a: String, b: String): Boolean = constantTimeEquals(a, b)

    fun pinnedTrustManager(fingerprint: String): X509TrustManager = PinnedTrustManager(fingerprint)

    /**
     * Open a TLS socket to the desktop's data channel with the fingerprint
     * pinned. The handshake is forced eagerly so a mismatch fails here rather
     * than halfway through a file.
     */
    fun connectPinned(ip: String, port: Int, fingerprint: String, timeoutMs: Int = 10_000): SSLSocket {
        val factory = pinnedSocketFactory(fingerprint)
        val socket = factory.createSocket() as SSLSocket
        socket.connect(java.net.InetSocketAddress(ip, port), timeoutMs)
        socket.startHandshake()
        return socket
    }

    // ─── Ed25519 device identity ─────────────────────────────────────────────

    /**
     * This device's private key, created on first use and kept in app-private
     * storage (not readable by other apps on a non-rooted device).
     */
    private fun privateKey(context: Context): Ed25519PrivateKeyParameters {
        val file = File(context.filesDir, KEY_FILE)

        if (file.exists()) {
            val bytes = file.readBytes()
            if (bytes.size == Ed25519PrivateKeyParameters.KEY_SIZE) {
                return Ed25519PrivateKeyParameters(bytes, 0)
            }
            Log.w(TAG, "مفتاح الهوية تالف — سيتم توليد مفتاح جديد")
        }

        val seed = ByteArray(Ed25519PrivateKeyParameters.KEY_SIZE)
        SecureRandom().nextBytes(seed)
        file.writeBytes(seed)
        // Best effort: strip group/other access where the filesystem honours it.
        runCatching {
            file.setReadable(false, false)
            file.setReadable(true, true)
        }
        return Ed25519PrivateKeyParameters(seed, 0)
    }

    /** This device's Ed25519 public key as lowercase hex. */
    fun publicKeyHex(context: Context): String =
        privateKey(context).generatePublicKey().encoded.toHex()

    /** Sign [message] with this device's key; returns lowercase hex. */
    fun sign(context: Context, message: ByteArray): String {
        val signer = Ed25519Signer()
        signer.init(true, privateKey(context))
        signer.update(message, 0, message.size)
        return signer.generateSignature().toHex()
    }

    /** Verify a peer's signature — used to authenticate the desktop back to us. */
    fun verify(publicKeyHex: String, message: ByteArray, signatureHex: String): Boolean {
        return runCatching {
            val pk = publicKeyHex.hexToBytes()
            val sig = signatureHex.hexToBytes()
            if (pk.size != 32 || sig.size != 64) return false

            val signer = Ed25519Signer()
            signer.init(false, Ed25519PublicKeyParameters(pk, 0))
            signer.update(message, 0, message.size)
            signer.verifySignature(sig)
        }.getOrDefault(false)
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────

    fun sha256Hex(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).toHex()

    private fun ByteArray.toHex(): String =
        joinToString("") { "%02x".format(it) }

    private fun String.hexToBytes(): ByteArray {
        require(length % 2 == 0) { "hex string must have an even length" }
        return ByteArray(length / 2) { i ->
            substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
    }

    /** Compare digests without leaking where they first differ. */
    private fun constantTimeEquals(a: String, b: String): Boolean {
        if (a.length != b.length) return false
        var diff = 0
        for (i in a.indices) diff = diff or (a[i].code xor b[i].code)
        return diff == 0
    }
}
