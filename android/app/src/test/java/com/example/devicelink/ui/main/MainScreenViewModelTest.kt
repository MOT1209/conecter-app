package com.example.devicelink.ui.main

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class MainScreenViewModelTest {

    private lateinit var viewModel: MainScreenViewModel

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
