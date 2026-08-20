package com.example.devicelink.ui.settings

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
import androidx.compose.ui.unit.dp
import com.example.devicelink.theme.Success

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(onBack: () -> Unit) {
    var deviceName       by remember { mutableStateOf("My Phone") }
    var autoDiscover     by remember { mutableStateOf(true) }
    var autoAccept       by remember { mutableStateOf(false) }
    var askBeforeReceive by remember { mutableStateOf(true) }
    var requireConfirm   by remember { mutableStateOf(true) }
    var darkTheme        by remember { mutableStateOf(true) }
    var clipboardSync    by remember { mutableStateOf(true) }
    var clipboardAuto    by remember { mutableStateOf(true) }
    var autoReconnect    by remember { mutableStateOf(true) }
    var bluetoothFallback by remember { mutableStateOf(true) }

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
                        IconButton(onClick = {}) { Icon(Icons.Default.Edit, null, modifier = Modifier.size(18.dp)) }
                    }
                    HorizontalDivider()
                    SettingRow("المظهر", sub = if (darkTheme) "داكن" else "فاتح") {
                        Switch(checked = darkTheme, onCheckedChange = { darkTheme = it })
                    }
                }
            }

            /* Connection */
            item { SectionHeader("الاتصال", Icons.Default.Wifi) }
            item {
                SettingsCard {
                    SettingRow("الاكتشاف التلقائي") {
                        Switch(checked = autoDiscover, onCheckedChange = { autoDiscover = it })
                    }
                    HorizontalDivider()
                    SettingRow("إعادة الاتصال التلقائي", sub = "إعادة المحاولة عند الانقطاع") {
                        Switch(checked = autoReconnect, onCheckedChange = { autoReconnect = it })
                    }
                    HorizontalDivider()
                    SettingRow("الاتصال عبر البلوتوث", sub = "كورة عند عدم توفر Wi-Fi") {
                        Switch(checked = bluetoothFallback, onCheckedChange = { bluetoothFallback = it })
                    }
                    HorizontalDivider()
                    SettingRow("النقل عبر الإنترنت", sub = "قريباً") {
                        Switch(checked = false, onCheckedChange = {}, enabled = false)
                    }
                }
            }

            /* Clipboard */
            item { SectionHeader("مزامنة الحافظة", Icons.Default.ContentPaste) }
            item {
                SettingsCard {
                    SettingRow("تفعيل المزامنة", sub = "مزامنة النصوص بين الأجهزة") {
                        Switch(checked = clipboardSync, onCheckedChange = { clipboardSync = it })
                    }
                    HorizontalDivider()
                    SettingRow("مزامنة تلقائية", sub = "مزامنة فورية عند نسخ النص") {
                        Switch(checked = clipboardAuto, onCheckedChange = { clipboardAuto = it })
                    }
                }
            }

            /* Transfers */
            item { SectionHeader("النقل", Icons.Default.FolderOpen) }
            item {
                SettingsCard {
                    SettingRow("مجلد الحفظ", sub = "Downloads/DeviceLink") {
                        IconButton(onClick = {}) { Icon(Icons.Default.ChevronRight, null) }
                    }
                    HorizontalDivider()
                    SettingRow("قبول تلقائي") {
                        Switch(checked = autoAccept, onCheckedChange = { autoAccept = it })
                    }
                    HorizontalDivider()
                    SettingRow("السؤال قبل الاستقبال") {
                        Switch(checked = askBeforeReceive, onCheckedChange = { askBeforeReceive = it })
                    }
                }
            }

            /* Security */
            item { SectionHeader("الأمان", Icons.Default.Shield) }
            item {
                SettingsCard {
                    SettingRow("تأكيد قبل الاتصال") {
                        Switch(checked = requireConfirm, onCheckedChange = { requireConfirm = it })
                    }
                    HorizontalDivider()
                    SettingRow("التشفير") {
                        Row(
                            modifier = Modifier.wrapContentSize(),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Lock, null, tint = Success, modifier = Modifier.size(16.dp))
                            Text("TLS 1.3", style = MaterialTheme.typography.labelMedium, color = Success, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    HorizontalDivider()
                    SettingRow("الأجهزة الموثوقة") {
                        IconButton(onClick = {}) { Icon(Icons.Default.ChevronRight, null) }
                    }
                }
            }

            /* About */
            item { SectionHeader("حول التطبيق", Icons.Default.Info) }
            item {
                SettingsCard {
                    SettingRow("الإصدار") { Text("0.1.0", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    HorizontalDivider()
                    SettingRow("الخصوصية") { IconButton(onClick = {}) { Icon(Icons.Default.ChevronRight, null) } }
                    HorizontalDivider()
                    SettingRow("مكتبات مفتوحة المصدر") { IconButton(onClick = {}) { Icon(Icons.Default.ChevronRight, null) } }
                }
            }

            item { Spacer(Modifier.height(32.dp)) }
        }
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
