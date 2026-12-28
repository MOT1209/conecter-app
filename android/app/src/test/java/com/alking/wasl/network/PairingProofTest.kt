package com.alking.wasl.network

import org.junit.Assert.assertEquals
import org.junit.Test

/** Same vectors as the tests in the desktop's security.rs. */
class PairingProofTest {

    private val code = "7K3M9QXV2B4D"

    @Test
    fun desktopProof_matchesSharedVector() = assertEquals(
        "51d64527374d615082b21a268acc82034af926d13a0e13215a8c035caa64f04d",
        SecureChannel.desktopPairingProof(code, "ab".repeat(32), "cd".repeat(32))
    )

    @Test
    fun phoneProof_matchesSharedVector() = assertEquals(
        "cf17bc1a7e59913a22e6ced0f3a8f4fcb042f7c53635e758bc20dc6277e6a96b",
        SecureChannel.phonePairingProof(
            code, "11".repeat(32), "android_12345678", "22".repeat(32), "cd".repeat(32)
        )
    )

    @Test
    fun typedCode_isNormalized() {
        assertEquals(code, normalizePairingCode(" 7k3m-9qxv-2b4d "))
        assertEquals("011", normalizePairingCode("oil"))
    }
}
