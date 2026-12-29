package com.alking.wasl.ui.home

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import com.alking.wasl.R
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.alking.wasl.network.DiscoveredDevice
import com.alking.wasl.network.TransferState
import com.alking.wasl.theme.*
import com.alking.wasl.ui.history.recentTransfers

/* ── Status Badge ── */
@Composable
fun StatusBadge(online: Boolean) {
    val bg = if (online) SuccessLight else Surface2Light
    val fg = if (online) Success else TextSecL
    val label = if (online) "متصل" else "غير متصل"
    val dot = if (online) Success else TextDisL

    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(4.dp))
            .background(if (MaterialTheme.colorScheme.background == BgDark) {
                if (online) SuccessDark else Surface2Dark
            } else bg)
            .padding(horizontal = 10.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Box(modifier = Modifier.size(6.dp).clip(CircleShape).background(dot))
        Text(label, style = MaterialTheme.typography.labelMedium, color = fg)
    }
}

/* ── Device Card ── */
@Composable
fun DeviceCard(device: DiscoveredDevice, online: Boolean, onConnect: () -> Unit) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onConnect),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(1.dp)
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(MaterialTheme.colorScheme.primaryContainer),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Default.Monitor, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(22.dp))
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(device.name, style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.onSurface)
                // Discovery does not carry the OS name; every peer on this
                // service type is a desktop, so label it as one rather than
                // asserting "Windows" for what could be macOS or Linux later.
                Text("جهاز سطح المكتب", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            StatusBadge(online = online)
            Spacer(Modifier.width(8.dp))
            Icon(Icons.Default.ChevronRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/* ── Transfer History Row ── */
@Composable
fun HistoryRow(record: Map<String, Any>) {
    val name      = record["file_name"] as? String ?: ""
    val direction = record["direction"] as? String ?: ""
    val status    = record["status"] as? String ?: ""
    val sizeBytes = record["file_size"] as? Long ?: 0L
    val sizeMb    = (sizeBytes / 1_000_000.0).let { if (it < 1) "${sizeBytes/1000} KB" else "${"%.1f".format(it)} MB" }

    val isCompleted = status == "COMPLETED"
    val isFailed    = status == "FAILED"

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(MaterialTheme.colorScheme.surface)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = if (direction == "INCOMING") Icons.Default.Download else Icons.Default.Upload,
            contentDescription = null,
            tint = if (direction == "INCOMING") MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(18.dp)
        )
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(sizeMb, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Icon(
            imageVector = if (isCompleted) Icons.Default.CheckCircle else if (isFailed) Icons.Default.Error else Icons.Default.Cancel,
            contentDescription = null,
            tint = if (isCompleted) Success else if (isFailed) Error else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(18.dp)
        )
    }
}

/* ── Active Transfer Card ── */
@Composable
fun ActiveTransferCard(
    transfer: TransferState,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onCancel: () -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(1.dp)
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(transfer.fileName, style = MaterialTheme.typography.headlineSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        "${(transfer.fileSize / 1_000_000)} MB · ${"%.1f".format(transfer.speedMbps)} MB/s",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Text(
                    "${(transfer.progress * 100).toInt()}%",
                    style = MaterialTheme.typography.headlineMedium,
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.Bold
                )
            }

            LinearProgressIndicator(
                progress = { transfer.progress.toFloat() },
                modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)),
                color = if (transfer.status == "PAUSED") Warning else MaterialTheme.colorScheme.primary,
                trackColor = MaterialTheme.colorScheme.surfaceVariant
            )

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                if (transfer.status == "PAUSED") {
                    TextButton(onClick = onResume) {
                        Icon(Icons.Default.PlayArrow, null, tint = Success, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("استئناف", color = Success)
                    }
                } else {
                    TextButton(onClick = onPause) {
                        Icon(Icons.Default.PauseCircle, null, tint = Warning, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("إيقاف", color = Warning)
                    }
                }
                TextButton(onClick = onCancel) {
                    Icon(Icons.Default.Cancel, null, tint = Error, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("إلغاء", color = Error)
                }
            }
        }
    }
}

/* ── Connection Banner ── */
@Composable
fun ConnectionBanner(isConnected: Boolean) {
    val bg by animateColorAsState(
        if (isConnected) SuccessLight.copy(alpha = 0.8f) else MaterialTheme.colorScheme.surfaceVariant,
        label = "bannerBg"
    )
    val fg = if (isConnected) Success else MaterialTheme.colorScheme.onSurfaceVariant
    val icon = if (isConnected) Icons.Default.Wifi else Icons.Default.WifiOff
    val label = if (isConnected) "متصل · مستعد لنقل الملفات" else "جاري البحث عن أجهزة..."

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(bg)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Icon(icon, null, tint = fg, modifier = Modifier.size(18.dp))
        Text(label, style = MaterialTheme.typography.bodyMedium, color = fg, fontWeight = FontWeight.Medium)
    }
}

/* ── Home Screen ── */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    isConnected: Boolean,
    discoveredDevices: List<DiscoveredDevice>,
    currentTransfer: TransferState?,
    history: List<Map<String, Any>>,
    onConnectDevice: (DiscoveredDevice) -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onCancel: () -> Unit,
    /** A file the user picked with the system picker, ready to send. */
    onSendFile: (Uri) -> Unit,
    /** No device is linked yet — take the user to discovery/pairing. */
    onNeedDevice: () -> Unit,
    onAddDevice: () -> Unit,
    onSettings: () -> Unit = {},
    onHistory: () -> Unit = {},
    /** Open the full-screen view of the transfer in progress. */
    onOpenTransfer: () -> Unit = {},
    onClipboardSync: () -> Unit = {},
    onLinkShare: (String) -> Unit = {},
    /** Reach any device, not just a paired computer on this network. */
    onInternet: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val pickFile = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) onSendFile(uri)
    }
    var showReceiveInfo by remember { mutableStateOf(false) }
    var showLinkDialog by remember { mutableStateOf(false) }
    var linkText by remember { mutableStateOf("") }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        // Same mark as the launcher icon — the placeholder glyph
                        // made the app look like a different product inside.
                        Image(
                            painter = painterResource(R.drawable.logo_wasl),
                            contentDescription = null,
                            modifier = Modifier.size(32.dp).clip(RoundedCornerShape(8.dp))
                        )
                        Text("وصل", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                    }
                },
                actions = {
                    IconButton(onClick = onAddDevice) {
                        Icon(Icons.Default.Add, "إضافة جهاز", tint = MaterialTheme.colorScheme.primary)
                    }
                    IconButton(onClick = onSettings) {
                        Icon(Icons.Default.Settings, "الإعدادات")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        containerColor = MaterialTheme.colorScheme.background
    ) { padding ->
        LazyColumn(
            modifier = modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            /* Connection Banner */
            item { ConnectionBanner(isConnected) }

            /* Quick Actions */
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(
                        // Picking a file only makes sense once a desktop is linked.
                        onClick = { if (isConnected) pickFile.launch("*/*") else onNeedDevice() },
                        modifier = Modifier.weight(1f).height(52.dp),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Default.Upload, null, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("إرسال", style = MaterialTheme.typography.labelLarge)
                    }
                    OutlinedButton(
                        onClick = { showReceiveInfo = true },
                        modifier = Modifier.weight(1f).height(52.dp),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Default.Download, null, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("استقبال", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }

            /* Any device, anywhere */
            item {
                FilledTonalButton(
                    onClick = onInternet,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Icon(Icons.Default.Public, null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("إرسال إلى أي جهاز عبر الإنترنت", style = MaterialTheme.typography.labelLarge)
                }
            }

            /* Clipboard & Link Actions */
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedButton(
                        onClick = onClipboardSync,
                        modifier = Modifier.weight(1f).height(48.dp),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Default.ContentPaste, null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("حافظة", style = MaterialTheme.typography.labelMedium)
                    }
                    OutlinedButton(
                        onClick = { linkText = ""; showLinkDialog = true },
                        modifier = Modifier.weight(1f).height(48.dp),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Default.Link, null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("مشاركة رابط", style = MaterialTheme.typography.labelMedium)
                    }
                }
            }

            /* Active Transfer */
            currentTransfer?.let {
                item {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("النقل الجاري", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                        TextButton(onClick = onOpenTransfer) { Text("تفاصيل") }
                    }
                    Spacer(Modifier.height(8.dp))
                    ActiveTransferCard(it, onPause, onResume, onCancel)
                }
            }

            /* Devices */
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("الأجهزة المتوفرة", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                    IconButton(onClick = onAddDevice) {
                        Icon(Icons.Default.Add, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                    }
                }
            }

            if (discoveredDevices.isEmpty()) {
                item {
                    Column(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                            .background(MaterialTheme.colorScheme.surface).padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(28.dp), strokeWidth = 2.dp)
                        Text("جاري البحث عن أجهزة...", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            } else {
                items(discoveredDevices, key = { it.id }) { DeviceCard(it, online = isConnected) { onConnectDevice(it) } }
            }

            /* History */
            item {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("آخر عمليات النقل", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                    TextButton(onClick = onHistory) { Text("عرض الكل") }
                }
            }

            if (history.isEmpty()) {
                item {
                    Box(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                            .background(MaterialTheme.colorScheme.surface).padding(24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("لا توجد عمليات نقل بعد", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            } else {
                // The database already returns newest-first; asking for the
                // first five keeps the newest rows (takeLast took the oldest).
                val recent = recentTransfers(history)
                items(
                    count = recent.size,
                    key = { i -> (recent[i]["id"] as? String) ?: (recent[i]["file_name"] as? String) ?: i },
                ) { i -> HistoryRow(recent[i]) }
            }
        }
    }

    /* Receiving is always on — explain rather than leaving a dead button. */
    if (showReceiveInfo) {
        AlertDialog(
            onDismissRequest = { showReceiveInfo = false },
            title = { Text("الاستقبال") },
            text = {
                Text(
                    if (isConnected)
                        "جهازك جاهز للاستقبال. عند إرسال ملف من الكمبيوتر سيظهر لك طلب موافقة قبل الحفظ."
                    else
                        "الاستقبال يعمل تلقائيًا، لكن يجب اقتران الجهازين أولًا حتى يتمكّن الكمبيوتر من الإرسال إليك."
                )
            },
            confirmButton = { TextButton(onClick = { showReceiveInfo = false }) { Text("حسنًا") } }
        )
    }

    /* Share a real link instead of a hardcoded placeholder. */
    if (showLinkDialog) {
        AlertDialog(
            onDismissRequest = { showLinkDialog = false },
            title = { Text("مشاركة رابط") },
            text = {
                OutlinedTextField(
                    value = linkText,
                    onValueChange = { linkText = it },
                    placeholder = { Text("https://...") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(
                    enabled = linkText.isNotBlank(),
                    onClick = { onLinkShare(linkText); showLinkDialog = false }
                ) { Text("مشاركة") }
            },
            dismissButton = {
                TextButton(onClick = { showLinkDialog = false }) { Text("إلغاء") }
            }
        )
    }
}
