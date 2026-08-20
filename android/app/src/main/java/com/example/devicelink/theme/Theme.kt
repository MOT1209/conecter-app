package com.example.devicelink.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColorScheme = lightColorScheme(
    primary             = AccentLight,
    onPrimary           = Color.White,
    primaryContainer    = Color(0xFFB2F0E8),
    onPrimaryContainer  = Color(0xFF003D35),
    secondary           = AccentLight,
    onSecondary         = Color.White,
    secondaryContainer  = Color(0xFFCCF5EF),
    onSecondaryContainer= Color(0xFF004039),
    background          = BgLight,
    onBackground        = TextPrimL,
    surface             = SurfaceLight,
    onSurface           = TextPrimL,
    surfaceVariant      = Surface2Light,
    onSurfaceVariant    = TextSecL,
    outline             = BorderLight,
    outlineVariant      = BorderLight,
    error               = Color(0xFFDC2626),
    onError             = Color.White,
    errorContainer      = Color(0xFFFEE2E2),
    onErrorContainer    = Color(0xFF7F1D1D),
    scrim               = Color(0x99000000),
)

private val DarkColorScheme = darkColorScheme(
    primary             = Accent,
    onPrimary           = Color(0xFF003D35),
    primaryContainer    = Color(0xFF005048),
    onPrimaryContainer  = Color(0xFFB2F0E8),
    secondary           = Accent,
    onSecondary         = Color(0xFF003D35),
    secondaryContainer  = Color(0xFF005048),
    onSecondaryContainer= Color(0xFFB2F0E8),
    background          = BgDark,
    onBackground        = TextPrimD,
    surface             = SurfaceDark,
    onSurface           = TextPrimD,
    surfaceVariant      = Surface2Dark,
    onSurfaceVariant    = TextSecD,
    outline             = BorderDark,
    outlineVariant      = BorderDark,
    error               = ErrorDarkFg,
    onError             = Color.White,
    errorContainer      = Color(0xFF7F1D1D),
    onErrorContainer    = ErrorDarkFg,
    scrim               = Color(0x99000000),
)

@Composable
fun DeviceLinkTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme,
        typography  = AppTypography,
        content     = content,
    )
}
