package com.alking.wasl

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.core.content.ContextCompat
import com.alking.wasl.theme.WaslTheme

class MainActivity : ComponentActivity() {

  private val requestNotifications =
    registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* best effort */ }
  private val requestStorage =
    registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* else it stays in the app */ }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    // The foreground-service notification needs runtime consent on Android 13+.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      requestNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    // Before Android 10, saving into Downloads needs this.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
      ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      requestStorage.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
    }

    enableEdgeToEdge()
    setContent {
      // The theme preference lives in settings; hoist it here so toggling it
      // repaints the whole app immediately.
      var darkTheme by remember { mutableStateOf(false) }
      LaunchedEffect(darkTheme) {
        // Otherwise the clock and battery follow the phone's theme, not ours.
        val bars = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { darkTheme }
        enableEdgeToEdge(bars, bars)
      }
      // The app speaks Arabic whatever the phone's language is.
      CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        WaslTheme(darkTheme = darkTheme) {
          Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            MainNavigation(onThemeChanged = { darkTheme = it })
          }
        }
      }
    }
  }
}
