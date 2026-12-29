package com.alking.wasl.ui.home

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.alking.wasl.R
import com.alking.wasl.network.TransferState

/** The first screen asks one thing: where is the other device? */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    /** Says so when the computer is connected already. */
    nearby: String?,
    transfer: TransferState?,
    onInternet: () -> Unit,
    onNearby: () -> Unit,
    onOpenTransfer: () -> Unit,
    onHistory: () -> Unit,
    onSettings: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Image(painterResource(R.drawable.logo_wasl), contentDescription = null, modifier = Modifier.size(32.dp))
                        Text("وصل", style = MaterialTheme.typography.headlineMedium)
                    }
                },
                actions = {
                    IconButton(onClick = onHistory) { Icon(Icons.Default.History, "السجل") }
                    IconButton(onClick = onSettings) { Icon(Icons.Default.Settings, "الإعدادات") }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = colors.background),
            )
        },
        containerColor = colors.background,
    ) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("أين الجهاز الآخر؟", style = MaterialTheme.typography.displayLarge, modifier = Modifier.padding(vertical = 8.dp))
            Choice(
                Icons.Default.Public, "في أي مكان", "أرسل واستقبل عبر الإنترنت برابط أو رقم من 4 خانات. يكفي أن يكون لديه متصفح.",
                colors.primary, colors.onPrimary, onInternet,
            )
            Choice(
                Icons.Default.Wifi, "على شبكتي", nearby ?: "كمبيوتر ويندوز عليه وصل، على شبكة Wi-Fi نفسها ودون إنترنت.",
                colors.surfaceVariant, colors.onSurface, onNearby,
            )
            transfer?.let {
                Surface(onClick = onOpenTransfer, shape = RoundedCornerShape(16.dp), color = colors.surface) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(it.fileName, style = MaterialTheme.typography.headlineSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        LinearProgressIndicator(progress = { it.progress.toFloat() }, modifier = Modifier.fillMaxWidth())
                    }
                }
            }
            Text(
                "لإرسال صور بسرعة: افتح المعرض، واضغط «مشاركة»، ثم اختر «وصل».",
                style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun Choice(icon: ImageVector, title: String, text: String, background: Color, foreground: Color, onClick: () -> Unit) {
    Surface(onClick = onClick, shape = RoundedCornerShape(20.dp), color = background, contentColor = foreground) {
        Column(Modifier.fillMaxWidth().padding(22.dp)) {
            Icon(icon, null, Modifier.size(30.dp))
            Spacer(Modifier.height(22.dp))
            Text(title, style = MaterialTheme.typography.headlineLarge)
            Spacer(Modifier.height(4.dp))
            Text(text, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
