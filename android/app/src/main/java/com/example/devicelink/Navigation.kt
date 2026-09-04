package com.example.devicelink

import android.app.Application
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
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
import com.example.devicelink.ui.transfer.IncomingTransferDialog
import com.example.devicelink.ui.transfer.TransferScreen

@Composable
fun MainNavigation() {
    val backStack = rememberNavBackStack(SplashDest)
    val context = LocalContext.current

    val vm: MainScreenViewModel = viewModel {
        val app = this[androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.APPLICATION_KEY] as Application
        MainScreenViewModel(app)
    }

    val isConnected     by vm.isConnected.collectAsStateWithLifecycle()
    val devices         by vm.discoveredDevices.collectAsStateWithLifecycle()
    val currentTransfer by vm.currentTransfer.collectAsStateWithLifecycle()
    val history         by vm.history.collectAsStateWithLifecycle()
    val incomingRequest by vm.pendingIncomingRequest.collectAsStateWithLifecycle()
    val pairingRequired by vm.pairingRequired.collectAsStateWithLifecycle()

    // Consent gate: shown over any screen, because a file can arrive at any time.
    incomingRequest?.let { request ->
        IncomingTransferDialog(
            request = request,
            onRespond = { id, accept -> vm.respondToIncomingRequest(id, accept) }
        )
    }

    // Tapping a discovered-but-unpaired device lands here: mDNS cannot hand us
    // the certificate fingerprint, so route the user to scan the desktop's QR.
    pairingRequired?.let { device ->
        AlertDialog(
            onDismissRequest = { vm.dismissPairingPrompt() },
            title = { Text("يلزم الاقتران") },
            text = {
                Text("امسح رمز QR المعروض في تطبيق الكمبيوتر لإتمام الاقتران مع «${device.name}».")
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.dismissPairingPrompt()
                    backStack.add(QRScanner)
                }) { Text("مسح الرمز") }
            },
            dismissButton = {
                TextButton(onClick = { vm.dismissPairingPrompt() }) { Text("لاحقًا") }
            }
        )
    }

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
                    pairingCode = "",
                    onBack      = { backStack.removeLastOrNull() },
                    onRefresh   = {},
                )
            }

            entry<QRScanner> {
                QRScannerScreen(
                    onScanned = { qrContent ->
                        backStack.removeLastOrNull() // close scanner
                        // The QR carries the desktop's TLS fingerprint; pairing
                        // fails closed if the payload is malformed or legacy.
                        if (!vm.pairFromQr(qrContent)) {
                            android.widget.Toast.makeText(
                                context,
                                "رمز اقتران غير صالح — استخدم الرمز المعروض في تطبيق الكمبيوتر",
                                android.widget.Toast.LENGTH_LONG
                            ).show()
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
