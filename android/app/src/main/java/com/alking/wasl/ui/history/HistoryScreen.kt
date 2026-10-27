package com.alking.wasl.ui.history

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.alking.wasl.theme.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen(
    history: List<Map<String, Any>>,
    onClearHistory: () -> Unit,
    onBack: () -> Unit,
) {
    var tab by remember { mutableIntStateOf(0) }
    var search by remember { mutableStateOf("") }
    var showConfirm by remember { mutableStateOf(false) }

    val tabs = listOf("الكل", "مُرسل", "مستقبَل")
    val filtered = history.filter { rec ->
        val direction = rec["direction"] as? String ?: ""
        val name = rec["file_name"] as? String ?: ""
        val dirMatch = tab == 0 || (tab == 1 && direction == "OUTGOING") || (tab == 2 && direction == "INCOMING")
        val searchMatch = search.isBlank() || name.contains(search, true)
        dirMatch && searchMatch
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("سجل النقل") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Default.ArrowBack, null) } },
                actions = {
                    IconButton(onClick = { showConfirm = true }) {
                        Icon(Icons.Default.DeleteForever, null, tint = Error)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        containerColor = MaterialTheme.colorScheme.background
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            /* Tabs */
            TabRow(
                selectedTabIndex = tab,
                containerColor = MaterialTheme.colorScheme.background,
                contentColor = MaterialTheme.colorScheme.primary
            ) {
                tabs.forEachIndexed { i, t ->
                    Tab(selected = tab == i, onClick = { tab = i }, text = { Text(t) })
                }
            }

            /* Search */
            OutlinedTextField(
                value = search, onValueChange = { search = it },
                modifier = Modifier.fillMaxWidth().padding(16.dp),
                placeholder = { Text("بحث في الملفات...") },
                leadingIcon = { Icon(Icons.Default.Search, null) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
            )

            /* List */
            if (filtered.isEmpty()) {
                Column(
                    modifier = Modifier.fillMaxSize(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Icon(Icons.Default.History, null, modifier = Modifier.size(48.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(12.dp))
                    Text(if (search.isNotBlank()) "لا توجد نتائج" else "لا توجد عمليات نقل", style = MaterialTheme.typography.headlineSmall)
                }
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    // getTransferHistory() is already newest-first; reversing
                    // here used to show the oldest transfer at the top.
                    items(sortedTransfers(filtered)) { rec ->
                        HistoryRowItem(rec)
                    }
                }
            }
        }
    }

    if (showConfirm) {
        AlertDialog(
            onDismissRequest = { showConfirm = false },
            title = { Text("حذف السجل") },
            text = { Text("هل تريد حذف جميع سجلات النقل؟ لا يمكن التراجع.") },
            confirmButton = {
                Button(
                    onClick = { onClearHistory(); showConfirm = false },
                    colors = ButtonDefaults.buttonColors(containerColor = Error)
                ) { Text("حذف") }
            },
            dismissButton = {
                OutlinedButton(onClick = { showConfirm = false }) { Text("إلغاء") }
            },
            shape = RoundedCornerShape(20.dp)
        )
    }
}

@Composable
private fun HistoryRowItem(record: Map<String, Any>) {
    val name      = record["file_name"] as? String ?: ""
    val direction = record["direction"] as? String ?: ""
    val status    = record["status"] as? String ?: ""
    val sizeBytes = record["file_size"] as? Long ?: 0L
    val sizeFmt   = if (sizeBytes >= 1_000_000) "${"%.1f".format(sizeBytes / 1e6)} MB" else "${sizeBytes / 1000} KB"

    val isCompleted = status == "COMPLETED"
    val isFailed    = status == "FAILED"
    val statusBg    = if (isCompleted) SuccessLight else if (isFailed) ErrorLight else MaterialTheme.colorScheme.surfaceVariant
    val statusFg    = if (isCompleted) Success else if (isFailed) Error else MaterialTheme.colorScheme.onSurfaceVariant
    val statusText  = if (isCompleted) "مكتمل" else if (isFailed) "فشل" else "ملغى"

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(1.dp)
    ) {
        Row(modifier = Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = if (direction == "INCOMING") Icons.Default.Download else Icons.Default.Upload,
                contentDescription = null,
                tint = if (direction == "INCOMING") MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp)
            )
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(sizeFmt, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Box(
                modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(statusBg).padding(horizontal = 8.dp, vertical = 3.dp)
            ) { Text(statusText, style = MaterialTheme.typography.labelMedium, color = statusFg) }
        }
    }
}
