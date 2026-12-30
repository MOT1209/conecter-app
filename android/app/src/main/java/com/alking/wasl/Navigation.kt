package com.alking.wasl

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
import com.alking.wasl.ui.discovery.DeviceDiscoveryScreen
import com.alking.wasl.ui.history.HistoryScreen
import com.alking.wasl.ui.home.HomeScreen
import com.alking.wasl.ui.home.NearbyScreen
import com.alking.wasl.ui.main.MainScreenViewModel
import com.alking.wasl.ui.onboarding.OnboardingScreen
import com.alking.wasl.ui.pairing.ManualCodeScreen
import com.alking.wasl.ui.pairing.QRScannerScreen
import com.alking.wasl.ui.settings.SettingsScreen
import com.alking.wasl.ui.splash.SplashScreen
import com.alking.wasl.ui.transfer.IncomingTransferDialog
import com.alking.wasl.ui.transfer.TransferScreen

@Composable
fun MainNavigation(onThemeChanged: (Boolean) -> Unit) {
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
    val darkTheme by vm.settings.darkTheme.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()

    // Repaint the whole app when the theme preference changes.
    LaunchedEffect(darkTheme) { onThemeChanged(darkTheme) }

    // Surface one-shot results (send errors, pairing outcome) instead of failing silently.
    LaunchedEffect(message) {
        message?.let {
            android.widget.Toast.makeText(context, it, android.widget.Toast.LENGTH_LONG).show()
            vm.consumeMessage()
        }
    }

    // Consent gate: shown over any screen, because a file can arrive at any time.
    incomingRequest?.let { request ->
        IncomingTransferDialog(
            request = request,
            onRespond = { id, accept -> vm.respondToIncomingRequest(id, accept) }
        )
    }

    // A newer signed APK was published: Android cannot install it silently, so
    // ask, then hand the download to the system installer.
    val availableUpdate by vm.availableUpdate.collectAsStateWithLifecycle()
    availableUpdate?.let { update ->
        AlertDialog(
            onDismissRequest = { vm.dismissUpdate() },
            title = { Text("يتوفر تحديث ${update.version}") },
            text = { Text(update.notes.ifBlank { "إصدار جديد من وصل جاهز للتثبيت." }) },
            confirmButton = {
                TextButton(onClick = { vm.downloadUpdate(); vm.dismissUpdate() }) { Text("تحديث الآن") }
            },
            dismissButton = {
                TextButton(onClick = { vm.dismissUpdate() }) { Text("لاحقًا") }
            }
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
                    // The onboarding screen existed but nothing ever reached it.
                    backStack.add(if (vm.settings.consumeFirstRun()) Onboarding else Main)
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
                    nearby     = if (isConnected) "متصل بالكمبيوتر" else null,
                    transfer   = currentTransfer,
                    onInternet = {
                        context.startActivity(android.content.Intent(context, com.alking.wasl.internet.InternetActivity::class.java))
                    },
                    onNearby       = { backStack.add(Nearby) },
                    onOpenTransfer = { backStack.add(Transfer) },
                    onHistory      = { backStack.add(History) },
                    onSettings     = { backStack.add(AppSettings) },
                )
            }

            entry<Nearby> {
                NearbyScreen(
                    isConnected     = isConnected,
                    discoveredDevices = devices,
                    currentTransfer = currentTransfer,
                    history         = history,
                    onConnectDevice = { vm.connectToDevice(it) },
                    onPause         = { vm.pauseTransfer() },
                    onResume        = { vm.resumeTransfer() },
                    onCancel        = { vm.cancelTransfer() },
                    onSendFile      = { uri -> vm.sendPickedFile(uri) },
                    onNeedDevice    = { backStack.add(Discovery) },
                    onAddDevice     = { backStack.add(Discovery) },
                    onBack          = { backStack.removeLastOrNull() },
                    onHistory       = { backStack.add(History) },
                    onOpenTransfer  = { backStack.add(Transfer) },
                    onClipboardSync = { vm.syncClipboard() },
                    onLinkShare     = { url -> vm.shareLink(url) },
                )
            }

            entry<Discovery> {
                DeviceDiscoveryScreen(
                    devices     = devices,
                    isConnected = isConnected,
                    isScanning  = devices.isEmpty(),
                    onBack      = { backStack.removeLastOrNull() },
                    onConnect   = { vm.connectToDevice(it); backStack.removeLastOrNull() },
                    onScanQR    = { backStack.add(QRScanner) },
                    onScanAgain = { vm.restartDiscovery() },
                    onEnterCode = { backStack.add(ManualCode) },
                )
            }

            entry<ManualCode> {
                ManualCodeScreen(
                    devices = devices,
                    onBack  = { backStack.removeLastOrNull() },
                    onPair  = { ip, port, code ->
                        vm.pairWithCode(ip, port, code)
                        backStack.removeLastOrNull()
                    },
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
                    onClearHistory = { vm.clearHistory() },
                    onBack         = { backStack.removeLastOrNull() },
                )
            }

            entry<AppSettings> {
                val darkTheme by vm.settings.darkTheme.collectAsStateWithLifecycle()
                val autoDiscover by vm.settings.autoDiscover.collectAsStateWithLifecycle()
                val clipboardSync by vm.settings.clipboardSync.collectAsStateWithLifecycle()
                val deviceName by vm.settings.deviceName.collectAsStateWithLifecycle()
                // Re-read on each entry so a device forgotten here disappears at once.
                var paired by remember { mutableStateOf(vm.pairedDevices()) }

                SettingsScreen(
                    darkTheme             = darkTheme,
                    onDarkThemeChange     = { vm.settings.setDarkTheme(it) },
                    autoDiscover          = autoDiscover,
                    onAutoDiscoverChange  = { vm.setAutoDiscover(it) },
                    clipboardSync         = clipboardSync,
                    onClipboardSyncChange = { vm.settings.setClipboardSync(it) },
                    deviceName            = deviceName,
                    onDeviceNameChange    = { vm.setDeviceName(it) },
                    downloadPath          = vm.downloadPath(),
                    appVersion            = BuildConfig.VERSION_NAME,
                    onCheckUpdate         = { vm.checkForUpdate(manual = true) },
                    pairedDevices         = paired,
                    onForgetDevice        = { id -> vm.forgetDevice(id); paired = vm.pairedDevices() },
                    onBack                = { backStack.removeLastOrNull() },
                )
            }
        }
    )
}

@kotlinx.serialization.Serializable
private data object SplashDest : androidx.navigation3.runtime.NavKey
