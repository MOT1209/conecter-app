package com.example.devicelink.network

import android.content.Context
import android.util.Log
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.File
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.SecureRandom
import java.security.Security
import java.security.cert.X509Certificate
import java.util.Date
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocketFactory

/**
 * TLS identity for the phone's *inbound* data channel.
 *
 * The desktop→phone direction needs encryption just as much as the other way
 * round, so the phone runs its own self-signed certificate here. Its
 * fingerprint is handed to the desktop inside the authenticated AUTH_RESPONSE,
 * and the desktop pins it — same trust-on-first-use model, in the other
 * direction, but bootstrapped over the already-authenticated control channel.
 */
object LocalTlsServer {

    private const val TAG = "LocalTlsServer"
    private const val KEYSTORE_FILE = "receiver_tls.p12"
    private const val ALIAS = "devicelink-receiver"
    private val PASSWORD = "devicelink".toCharArray()

    init {
        // The platform's stripped-down BC build cannot sign certificates.
        Security.removeProvider("BC")
        Security.addProvider(BouncyCastleProvider())
    }

    @Volatile private var cachedFactory: SSLServerSocketFactory? = null
    @Volatile private var cachedFingerprint: String? = null

    /** SHA-256 of the phone's certificate, lowercase hex, for the desktop to pin. */
    fun fingerprint(context: Context): String {
        cachedFingerprint?.let { return it }
        val store = loadOrCreateKeyStore(context)
        val cert = store.getCertificate(ALIAS) as X509Certificate
        return SecureChannel.sha256Hex(cert.encoded).also { cachedFingerprint = it }
    }

    /** Server socket factory presenting the phone's certificate. */
    fun serverSocketFactory(context: Context): SSLServerSocketFactory {
        cachedFactory?.let { return it }

        val store = loadOrCreateKeyStore(context)
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        kmf.init(store, PASSWORD)

        // "TLS" negotiates the best mutually supported version rather than
        // capping the data channel at 1.2.
        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(kmf.keyManagers, null, SecureRandom())

        return sslContext.serverSocketFactory.also { cachedFactory = it }
    }

    // ─── Key material ────────────────────────────────────────────────────────

    private fun loadOrCreateKeyStore(context: Context): KeyStore {
        val file = File(context.filesDir, KEYSTORE_FILE)
        val store = KeyStore.getInstance("PKCS12")

        if (file.exists()) {
            runCatching {
                file.inputStream().use { store.load(it, PASSWORD) }
                if (store.containsAlias(ALIAS)) return store
            }.onFailure { Log.w(TAG, "keystore تالف — سيُعاد إنشاؤه", it) }
        }

        store.load(null, PASSWORD)

        val generator = KeyPairGenerator.getInstance("RSA")
        generator.initialize(2048, SecureRandom())
        val keyPair = generator.generateKeyPair()

        val now = System.currentTimeMillis()
        val subject = X500Name("CN=DeviceLink Receiver")
        val builder = JcaX509v3CertificateBuilder(
            subject,                                   // self-signed: issuer == subject
            BigInteger.valueOf(now),
            Date(now - 60_000),                        // tolerate a little clock skew
            Date(now + 10L * 365 * 24 * 60 * 60 * 1000), // 10 years
            subject,
            keyPair.public
        )

        val signer = JcaContentSignerBuilder("SHA256withRSA")
            .setProvider(BouncyCastleProvider.PROVIDER_NAME)
            .build(keyPair.private)

        val certificate = JcaX509CertificateConverter()
            .setProvider(BouncyCastleProvider.PROVIDER_NAME)
            .getCertificate(builder.build(signer))

        store.setKeyEntry(ALIAS, keyPair.private, PASSWORD, arrayOf<java.security.cert.Certificate>(certificate))
        file.outputStream().use { store.store(it, PASSWORD) }
        Log.d(TAG, "تم إنشاء شهادة استقبال جديدة")

        return store
    }
}
