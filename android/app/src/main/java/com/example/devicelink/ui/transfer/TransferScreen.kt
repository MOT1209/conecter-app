package com.example.devicelink.ui.transfer

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.devicelink.network.TransferState
import com.example.devicelink.theme.*

/* ── Incoming File BottomSheet ── */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun IncomingFileSheet(
    fileName: String,
    fileSizeMb: Long,
    deviceName: String,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
) {
    ModalBottomSheet(onDismissRequest = onDecline) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 40.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text("📩 ملف وارد", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                "$deviceName يريد إرسال:",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Column(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant).padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(fileName, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
                Text("$fileSizeMb MB", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = onDecline, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp)) {
                    Text("رفض")
                }
                Button(onClick = onAccept, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp)) {
                    Text("قبول")
                }
            }
        }
    }
}

/* ── Transfer Progress Screen ── */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TransferScreen(
    transfer: TransferState,
    isSending: Boolean,
    deviceName: String,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onCancel: () -> Unit,
    onDone: () -> Unit,
) {
    val pct = (transfer.progress * 100).toInt()
    val isCompleted = transfer.status == "COMPLETED"
    val isFailed    = transfer.status == "FAILED"
    val isPaused    = transfer.status == "PAUSED"

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (isSending) "جارٍ الإرسال" else "جارٍ الاستقبال") },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        containerColor = MaterialTheme.colorScheme.background
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(24.dp)
        ) {
            Spacer(Modifier.height(16.dp))

            /* Direction indicator */
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                Box(
                    modifier = Modifier.size(52.dp).clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.primaryContainer),
                    contentAlignment = Alignment.Center
                ) { Text(if (isSending) "📱" else "💻", fontSize = 24.sp) }
                Icon(
                    Icons.Default.ArrowForward, null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(24.dp)
                )
                Box(
                    modifier = Modifier.size(52.dp).clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.primaryContainer),
                    contentAlignment = Alignment.Center
                ) { Text(if (isSending) "💻" else "📱", fontSize = 24.sp) }
            }

            if (isCompleted) {
                /* Success */
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(
                        modifier = Modifier.size(80.dp).clip(CircleShape).background(SuccessLight),
                        contentAlignment = Alignment.Center
                    ) { Icon(Icons.Default.CheckCircle, null, tint = Success, modifier = Modifier.size(48.dp)) }
                    Text("اكتمل النقل!", style = MaterialTheme.typography.headlineLarge, color = Success, fontWeight = FontWeight.Bold)
                    Text("تم إرسال ${transfer.fileName}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = onDone, modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(12.dp)) {
                        Text("العودة للرئيسية")
                    }
                }
            } else if (isFailed) {
                /* Failure */
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(
                        modifier = Modifier.size(80.dp).clip(CircleShape).background(ErrorLight),
                        contentAlignment = Alignment.Center
                    ) { Icon(Icons.Default.Error, null, tint = Error, modifier = Modifier.size(48.dp)) }
                    Text("فشل النقل", style = MaterialTheme.typography.headlineLarge, color = Error, fontWeight = FontWeight.Bold)
                    Text("انقطع الاتصال بـ $deviceName", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = onDone, modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(12.dp)) {
                        Text("إعادة المحاولة")
                    }
                    OutlinedButton(onClick = onDone, modifier = Modifier.fillMaxWidth()) { Text("إلغاء") }
                }
            } else {
                /* In Progress */
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(1.dp)
                ) {
                    Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(transfer.fileName, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                                Text("${transfer.fileSize / 1_000_000} MB", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text(
                                "$pct%",
                                fontSize = 28.sp,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }

                        LinearProgressIndicator(
                            progress = { transfer.progress.toFloat() },
                            modifier = Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp)),
                            color = if (isPaused) Warning else MaterialTheme.colorScheme.primary,
                            trackColor = MaterialTheme.colorScheme.surfaceVariant
                        )

                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(
                                "${(transfer.fileSize * transfer.progress / 1_000_000).toInt()} MB / ${transfer.fileSize / 1_000_000} MB",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Text(
                                "${"%.1f".format(transfer.speedMbps)} MB/s",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }

                        if (isPaused) {
                            Row(
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp))
                                    .background(WarningLight.copy(0.6f)).padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(Icons.Default.PauseCircle, null, tint = Warning, modifier = Modifier.size(16.dp))
                                Text("مؤقف", style = MaterialTheme.typography.labelMedium, color = Warning)
                            }
                        }
                    }
                }

                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (isPaused) {
                        Button(onClick = onResume, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp)) {
                            Icon(Icons.Default.PlayArrow, null, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("استئناف")
                        }
                    } else {
                        OutlinedButton(onClick = onPause, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(12.dp)) {
                            Icon(Icons.Default.PauseCircle, null, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("إيقاف")
                        }
                    }
                    Button(
                        onClick = onCancel,
                        modifier = Modifier.weight(1f).height(52.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Error)
                    ) {
                        Icon(Icons.Default.Cancel, null, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("إلغاء")
                    }
                }
            }
        }
    }
}
