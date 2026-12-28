package com.alking.wasl.ui.pairing

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.alking.wasl.network.DiscoveredDevice
import com.alking.wasl.network.PAIRING_CODE_LENGTH
import com.alking.wasl.network.WaslPorts
import com.alking.wasl.network.normalizePairingCode

/**
 * Pair by typing the short code the desktop shows, for when the camera cannot
 * be used. The desktop proves it knows the code (HMAC over our nonce and its
 * certificate fingerprint) — the code itself never leaves this phone.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManualCodeScreen(
    devices: List<DiscoveredDevice>,
    onBack: () -> Unit,
    onPair: (ip: String, port: Int, code: String) -> Unit,
) {
    // Prefer a device already found on the network; fall back to typing an IP.
    var selected by remember(devices) { mutableStateOf(devices.firstOrNull()) }
    var manualIp by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }

    val ip = selected?.ipAddress ?: manualIp.trim()
    val port = selected?.port ?: WaslPorts.CONTROL
    val canPair = ip.isNotBlank() && code.length == PAIRING_CODE_LENGTH

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الاقتران بالكود") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        },
        containerColor = MaterialTheme.colorScheme.background
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            Text(
                "افتح تطبيق وصل على الكمبيوتر واكتب الكود المكوّن من 12 حرفًا ورقمًا المعروض بجانب رمز QR.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            if (devices.isNotEmpty()) {
                Text("اختر الجهاز", style = MaterialTheme.typography.labelLarge)
                devices.forEach { device ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        RadioButton(
                            selected = selected?.id == device.id,
                            onClick = { selected = device }
                        )
                        Column {
                            Text(device.name, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                "${device.ipAddress}:${device.port}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = selected == null, onClick = { selected = null })
                    Text("إدخال عنوان يدويًا", style = MaterialTheme.typography.bodyMedium)
                }
            }

            if (selected == null) {
                OutlinedTextField(
                    value = manualIp,
                    onValueChange = { manualIp = it },
                    label = { Text("عنوان IP للكمبيوتر") },
                    placeholder = { Text("192.168.1.20") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                )
            }

            OutlinedTextField(
                value = code,
                onValueChange = { input ->
                    code = normalizePairingCode(input)
                },
                label = { Text("كود الاقتران") },
                placeholder = { Text("7K3M9QXV2B4D") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(
                    // Latin keyboard with no suggestions; the text itself stays visible.
                    keyboardType = KeyboardType.Password,
                    capitalization = KeyboardCapitalization.Characters,
                    autoCorrectEnabled = false
                ),
                textStyle = MaterialTheme.typography.headlineSmall.copy(
                    fontFamily = FontFamily.Monospace,
                    textAlign = TextAlign.Center,
                    letterSpacing = 2.sp
                ),
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
            )

            Button(
                onClick = { onPair(ip, port, code) },
                enabled = canPair,
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(12.dp)
            ) { Text("اقتران", style = MaterialTheme.typography.labelLarge) }

            Text(
                "الكود صالح 5 دقائق ولجهاز واحد، ويتجدد تلقائيًا على شاشة الكمبيوتر. الشرطات اختيارية.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}
