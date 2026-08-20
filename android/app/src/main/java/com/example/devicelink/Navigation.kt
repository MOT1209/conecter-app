package com.example.devicelink

import android.app.Application
import androidx.compose.runtime.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberNavBackStack
import androidx.navigation3.ui.NavDisplay
import com.example.devicelink.ui.discovery.DeviceDiscoveryScreen
import com.example.devicelink.ui.history.HistoryScreen
import com.example.devicelink.ui.home.HomeScreen
import com.example.devicelink.ui.main.MainScreenViewModel
import com.example.devicelink.ui.onboarding.OnboardingScreen
import com.example.devicelink.ui.pairing.QRPairingScreen
import com.example.devicelink.ui.pairing.QRScannerScreen
import com.example.devicelink.ui.settings.SettingsScreen
import com.example.devicelink.ui.splash.SplashScreen
import com.example.devicelink.ui.transfer.TransferScreen
import kotlinx.serialization.json.jsonObject

@Composable
fun MainNavigation() {
    val backStack = rememberNavBackStack(SplashDest)

    val vm: MainScreenViewModel = viewModel {
        val app = this[androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.APPLICATION_KEY] as Application
        MainScreenViewModel(app)
    }

    val isConnected     by vm.isConnected.collectAsStateWithLifecycle()
    val devices         by vm.discoveredDevices.collectAsStateWithLifecycle()
    val currentTransfer by vm.currentTransfer.collectAsStateWithLifecycle()
    val history         by vm.history.collectAsStateWithLifecycle()

    NavDisplay(
        backStack = backStack,
        onBack = { backStack.removeLastOrNull() },
        entryProvider = entryProvider {

            entry<SplashDest> {
                SplashScreen(onFinished = {
                    backStack.removeLastOrNull()
                    backStack.add(Main)
                })
            }

            entry<Onboarding> {
                OnboardingScreen(onFinished = {
                    backStack.removeLastOrNull()
                    backStack.add(Main)
                })
            }

            entry<Main> {
                HomeScreen(
                    isConnected     = isConnected,
                    discoveredDevices = devices,
                    currentTransfer = currentTransfer,
                    history         = history,
                    onConnectDevice = { vm.connectToDevice(it) },
                    onPause         = { vm.pauseTransfer() },
                    onResume        = { vm.resumeTransfer() },
                    onCancel        = { vm.cancelTransfer() },
                    onSend          = { backStack.add(Discovery) },
                    onAddDevice     = { backStack.add(Discovery) },
                    onSettings      = { backStack.add(AppSettings) },
                    onHistory       = { backStack.add(History) },
                )
            }

            entry<Discovery> {
                DeviceDiscoveryScreen(
                    devices     = devices,
                    isScanning  = devices.isEmpty(),
                    onBack      = { backStack.removeLastOrNull() },
                    onConnect   = { vm.connectToDevice(it); backStack.removeLastOrNull() },
                    onScanQR    = { backStack.add(QRScanner) },
                    onScanAgain = { vm.restartDiscovery() },
                    onEnterCode = { backStack.add(QRPairing) },
                )
            }

            entry<QRPairing> {
                QRPairingScreen(
                    qrData      = "",
                    pairingCode = "A3F7-9K2M",
                    onBack      = { backStack.removeLastOrNull() },
                    onRefresh   = {},
                )
            }

            entry<QRScanner> {
                QRScannerScreen(
                    onScanned = { qrContent ->
                        backStack.removeLastOrNull() // close scanner
                        // QR payload JSON: {"id":"...","ip":"...","port":50321}
                        runCatching {
                            val json = kotlinx.serialization.json.Json.parseToJsonElement(qrContent)
                            val obj  = json.jsonObject
                            val id   = obj["id"]?.toString()?.trim('"') ?: "unknown"
                            val ip   = obj["ip"]?.toString()?.trim('"') ?: return@runCatching
                            val port = obj["port"]?.toString()?.toIntOrNull() ?: 50321
                            val device = com.example.devicelink.network.DiscoveredDevice(
                                id = id, name = "WindowsPC", ipAddress = ip, port = port
                            )
                            vm.connectToDevice(device)
                        }
                    },
                    onBack = { backStack.removeLastOrNull() },
                )
            }

            entry<Transfer> {
                currentTransfer?.let { t ->
                    TransferScreen(
                        transfer   = t,
                        isSending  = true,
                        deviceName = "الجهاز",
                        onPause    = { vm.pauseTransfer() },
                        onResume   = { vm.resumeTransfer() },
                        onCancel   = { vm.cancelTransfer(); backStack.removeLastOrNull() },
                        onDone     = { backStack.removeLastOrNull() },
                    )
                }
            }

            entry<History> {
                HistoryScreen(
                    history        = history,
                    onClearHistory = { vm.refreshHistory() },
                    onBack         = { backStack.removeLastOrNull() },
                )
            }

            entry<AppSettings> {
                SettingsScreen(onBack = { backStack.removeLastOrNull() })
            }
        }
    )
}

@kotlinx.serialization.Serializable
private data object SplashDest : androidx.navigation3.runtime.NavKey
