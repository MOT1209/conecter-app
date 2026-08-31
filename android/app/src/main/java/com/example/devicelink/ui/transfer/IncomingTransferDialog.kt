package com.example.devicelink.ui.transfer

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.devicelink.network.IncomingRequest
import kotlinx.coroutines.delay

private const val APPROVAL_TIMEOUT_SECONDS = 30

/**
 * Consent gate for a file the desktop wants to send.
 *
 * The transfer id is only registered with the receiver once the user taps
 * "قبول" here, so dismissing this dialog — or letting the countdown run out —
 * leaves the phone with nothing written to storage.
 */
@Composable
fun IncomingTransferDialog(
    request: IncomingRequest,
    onRespond: (transferId: String, accept: Boolean) -> Unit,
) {
    var remaining by remember(request.transferId) { mutableIntStateOf(APPROVAL_TIMEOUT_SECONDS) }

    LaunchedEffect(request.transferId) {
        while (remaining > 0) {
            delay(1000)
            remaining -= 1
        }
        onRespond(request.transferId, false)
    }

    AlertDialog(
        onDismissRequest = { onRespond(request.transferId, false) },
        icon = { Icon(Icons.Default.Warning, contentDescription = null) },
        title = { Text("طلب استلام ملف") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "من: ${request.deviceName}",
                    style = MaterialTheme.typography.bodyMedium
                )
                Text(
                    text = request.fileName,
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = formatSize(request.fileSize),
                    style = MaterialTheme.typography.bodySmall
                )
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "يُرفض تلقائياً خلال $remaining ثانية",
                        style = MaterialTheme.typography.labelSmall
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onRespond(request.transferId, true) }) {
                Text("قبول")
            }
        },
        dismissButton = {
            TextButton(onClick = { onRespond(request.transferId, false) }) {
                Text("رفض")
            }
        }
    )
}

private fun formatSize(bytes: Long): String {
    if (bytes < 1024) return "$bytes بايت"
    val units = listOf("كيلوبايت", "ميغابايت", "غيغابايت")
    var value = bytes / 1024.0
    var unit = 0
    while (value >= 1024 && unit < units.lastIndex) {
        value /= 1024
        unit++
    }
    return "%.1f %s".format(value, units[unit])
}
