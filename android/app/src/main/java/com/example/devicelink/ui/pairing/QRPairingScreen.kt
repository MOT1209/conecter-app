package com.example.devicelink.ui.pairing

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QRPairingScreen(
    qrData: String,
    pairingCode: String,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
) {
    val clipboard = LocalClipboardManager.current
    var countdown by remember { mutableIntStateOf(5 * 60) }

    LaunchedEffect(Unit) {
        while (countdown > 0) {
            delay(1000)
            countdown--
        }
    }

    val mm = countdown / 60
    val ss = countdown % 60

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("ربط جهاز جديد") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Default.ArrowBack, null) } },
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
            Text(
                "امسح هذا الكود بالجهاز الآخر",
                style = MaterialTheme.typography.headlineSmall,
                textAlign = TextAlign.Center
            )

            /* QR Placeholder (white background) */
            Box(
                modifier = Modifier
                    .size(220.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(Color.White)
                    .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(24.dp)),
                contentAlignment = Alignment.Center
            ) {
                if (qrData.isNotBlank()) {
                    /* Replace with actual QR composable / library in full impl */
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("▓▓▓░░▓░▓▓░░░░▓", fontFamily = FontFamily.Monospace, fontSize = 10.sp)
                        Text("░▓░░▓░░░▓░▓▓░░▓", fontFamily = FontFamily.Monospace, fontSize = 10.sp)
                        Text("▓░▓▓░░▓░░░▓░░▓▓", fontFamily = FontFamily.Monospace, fontSize = 10.sp)
                        Text("░░░▓▓░▓░░▓░▓░▓░", fontFamily = FontFamily.Monospace, fontSize = 10.sp)
                        Text("▓▓░░░▓░▓▓░░░░▓░", fontFamily = FontFamily.Monospace, fontSize = 10.sp)
                        Spacer(Modifier.height(4.dp))
                        Text("QR Code", fontSize = 10.sp, color = Color.Gray)
                    }
                } else {
                    CircularProgressIndicator()
                }
            }

            Text("أو", color = MaterialTheme.colorScheme.onSurfaceVariant)

            /* Pairing Code */
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("كود الاقتران", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(MaterialTheme.colorScheme.primaryContainer)
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        pairingCode,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                        letterSpacing = 3.sp
                    )
                    IconButton(
                        onClick = { clipboard.setText(AnnotatedString(pairingCode)) },
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(Icons.Default.ContentCopy, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                    }
                }
            }

            /* Status */
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                Text("بانتظار الجهاز...", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }

            /* Countdown */
            Text(
                "ينتهي الصلاحية خلال ${mm}:${ss.toString().padStart(2, '0')}",
                style = MaterialTheme.typography.bodySmall,
                color = if (countdown < 60) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
            )

            if (countdown == 0) {
                Button(onClick = { onRefresh(); /* reset */ }, shape = RoundedCornerShape(10.dp)) {
                    Icon(Icons.Default.Refresh, null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("تجديد الكود")
                }
            }
        }
    }
}

/* ── Incoming Connection Dialog ── */
@Composable
fun IncomingConnectionDialog(
    deviceName: String,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDecline,
        title = { Text("طلب اتصال") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(
                    modifier = Modifier.size(52.dp).clip(RoundedCornerShape(12.dp))
                        .background(MaterialTheme.colorScheme.primaryContainer)
                        .align(Alignment.CenterHorizontally),
                    contentAlignment = Alignment.Center
                ) { Text("💻", fontSize = 24.sp) }
                Text(deviceName, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                Text("يريد الاتصال بجهازك", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            Button(onClick = onAccept, shape = RoundedCornerShape(10.dp)) { Text("قبول") }
        },
        dismissButton = {
            OutlinedButton(onClick = onDecline, shape = RoundedCornerShape(10.dp)) { Text("رفض") }
        },
        shape = RoundedCornerShape(20.dp)
    )
}
