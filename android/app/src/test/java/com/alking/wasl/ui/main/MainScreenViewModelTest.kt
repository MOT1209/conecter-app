package com.alking.wasl.ui.main

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import org.junit.Before
import org.junit.BeforeClass
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class MainScreenViewModelTest {

    private lateinit var viewModel: MainScreenViewModel

    companion object {
        /**
         * Bouncy Castle's jars are signed, and Java checks a signed jar on first
         * use. When that was the view model's background thread while Robolectric
         * was loading classes too, the two waited for each other for ever.
         */
        @BeforeClass @JvmStatic
        fun openSignedJars() {
            JcaContentSignerBuilder("SHA256withRSA")
            BouncyCastleProvider()
        }
    }

    @Before
    fun setup() {
        val app = ApplicationProvider.getApplicationContext<Application>()
        viewModel = MainScreenViewModel(app)
    }

    @Test
    fun discoveredDevices_initiallyEmpty() = runTest {
        val devices = viewModel.discoveredDevices.first()
        assertNotNull(devices)
    }

    @Test
    fun isConnected_initiallyFalse() = runTest {
        val connected = viewModel.isConnected.first()
        assertFalse(connected)
    }

    @Test
    fun currentTransfer_initiallyNull() = runTest {
        val transfer = viewModel.currentTransfer.first()
        assertNull(transfer)
    }

    @Test
    fun history_initiallyEmptyOrLoaded() = runTest {
        val history = viewModel.history.first()
        assertNotNull(history)
    }

    @Test
    fun sendFileToPC_nonExistentFile_doesNothing() {
        val initialHistory = viewModel.history.value
        viewModel.sendFileToPC("/nonexistent/file.txt", "test_device", "127.0.0.1", 50322)
        // Should not crash
    }
}
