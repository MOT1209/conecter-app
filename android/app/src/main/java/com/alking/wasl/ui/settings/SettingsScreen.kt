package com.alking.wasl.ui.settings

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.alking.wasl.network.PairingPayload
import com.alking.wasl.theme.Success

/**
 * Every control here is backed by real state: switches persist through
 * SettingsRepository and drive actual behaviour. Rows for features that do not
 * exist (Bluetooth, internet relay) were removed rather than left as decoration.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    darkTheme: Boolean,
    onDarkThemeChange: (Boolean) -> Unit,
    autoDiscover: Boolean,
    onAutoDiscoverChange: (Boolean) -> Unit,
    clipboardSync: Boolean,
    onClipboardSyncChange: (Boolean) -> Unit,
    deviceName: String,
    onDeviceNameChange: (String) -> Unit,
    downloadPath: String,
    appVersion: String,
    onCheckUpdate: () -> Unit,
    pairedDevices: List<PairingPayload>,
    onForgetDevice: (String) -> Unit,
    onBack: () -> Unit,
) {
    var editingName by remember { mutableStateOf(false) }
    var nameDraft by remember(deviceName) { mutableStateOf(deviceName) }
    var showTrusted by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الإعدادات") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Default.ArrowBack, null) } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        containerColor = MaterialTheme.colorScheme.background
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            /* General */
            item { SectionHeader("عام", Icons.Default.Settings) }
            item {
                SettingsCard {
                    SettingRow("اسم الجهاز", sub = deviceName) {
                        IconButton(onClick = { nameDraft = deviceName; editingName = true }) {
                            Icon(Icons.Default.Edit, "تعديل الاسم", modifier = Modifier.size(18.dp))
                        }
                    }
                    HorizontalDivider()
                    SettingRow("المظهر", sub = if (darkTheme) "داكن" else "فاتح") {
                        Switch(checked = darkTheme, onCheckedChange = onDarkThemeChange)
                    }
                }
            }

            /* Connection */
            item { SectionHeader("الاتصال", Icons.Default.Wifi) }
            item {
                SettingsCard {
                    SettingRow("الاكتشاف التلقائي", sub = "البحث عن الأجهزة على الشبكة المحلية") {
                        Switch(checked = autoDiscover, onCheckedChange = onAutoDiscoverChange)
                    }
                }
            }

            /* Clipboard */
            item { SectionHeader("مزامنة الحافظة", Icons.Default.ContentPaste) }
            item {
                SettingsCard {
                    SettingRow("تفعيل المزامنة", sub = "إرسال نص الحافظة إلى الكمبيوتر") {
                        Switch(checked = clipboardSync, onCheckedChange = onClipboardSyncChange)
                    }
                }
            }

            /* Transfers */
            item { SectionHeader("النقل", Icons.Default.FolderOpen) }
            item {
                SettingsCard {
                    SettingRow("مجلد الحفظ", sub = downloadPath) {}
                    HorizontalDivider()
                    SettingRow("السؤال قبل الاستقبال", sub = "كل ملف وارد يحتاج موافقتك") {
                        Text("مفعّل دائمًا", style = MaterialTheme.typography.labelMedium, color = Success)
                    }
                }
            }

            /* Security */
            item { SectionHeader("الأمان", Icons.Default.Shield) }
            item {
                SettingsCard {
                    SettingRow("التشفير", sub = "على قناتي التحكم والبيانات") {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Lock, null, tint = Success, modifier = Modifier.size(16.dp))
                            Text("TLS 1.2+", style = MaterialTheme.typography.labelMedium, color = Success, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    HorizontalDivider()
                    SettingRow("الأجهزة المقترنة", sub = "${pairedDevices.size} جهاز") {
                        IconButton(onClick = { showTrusted = true }) { Icon(Icons.Default.ChevronRight, "عرض") }
                    }
                }
            }

            /* About */
            item { SectionHeader("حول التطبيق", Icons.Default.Info) }
            item {
                SettingsCard {
                    SettingRow("الإصدار") {
                        Text(appVersion, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    HorizontalDivider()
                    SettingRow("التحديثات", sub = "يفحص وصل وجود إصدار أحدث عند فتحه") {
                        TextButton(onClick = onCheckUpdate) { Text("بحث عن تحديث") }
                    }
                }
            }

            item { Spacer(Modifier.height(32.dp)) }
        }
    }

    if (editingName) {
        AlertDialog(
            onDismissRequest = { editingName = false },
            title = { Text("اسم الجهاز") },
            text = {
                OutlinedTextField(
                    value = nameDraft,
                    onValueChange = { nameDraft = it },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(onClick = { onDeviceNameChange(nameDraft); editingName = false }) { Text("حفظ") }
            },
            dismissButton = { TextButton(onClick = { editingName = false }) { Text("إلغاء") } }
        )
    }

    if (showTrusted) {
        AlertDialog(
            onDismissRequest = { showTrusted = false },
            title = { Text("الأجهزة المقترنة") },
            text = {
                if (pairedDevices.isEmpty()) {
                    Text("لا توجد أجهزة مقترنة بعد.")
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        pairedDevices.forEach { device ->
                            Row(
                                Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(device.deviceName, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(device.ip, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                TextButton(onClick = { onForgetDevice(device.deviceId) }) { Text("نسيان") }
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showTrusted = false }) { Text("إغلاق") } }
        )
    }
}

@Composable
private fun SectionHeader(title: String, icon: ImageVector) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(icon, null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
        Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun SettingsCard(content: @Composable ColumnScope.() -> Unit) {
    Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(1.dp)
    ) {
        Column(Modifier.fillMaxWidth(), content = content)
    }
}

@Composable
private fun SettingRow(label: String, sub: String? = null, trailing: @Composable () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (sub != null) Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        trailing()
    }
}
