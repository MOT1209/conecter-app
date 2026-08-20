package com.example.devicelink.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColorScheme = lightColorScheme(
    primary          = Primary,
    onPrimary        = Color.White,
    primaryContainer = Primary10,
    secondary        = Secondary,
    onSecondary      = Color.White,
    background       = BgLight,
    onBackground     = TextPrimL,
    surface          = SurfaceLight,
    onSurface        = TextPrimL,
    surfaceVariant   = Surface2Light,
    onSurfaceVariant = TextSecL,
    outline          = BorderLight,
    error            = Error,
    onError          = Color.White,
)

private val DarkColorScheme = darkColorScheme(
    primary          = Color(0xFF3B82F6),
    onPrimary        = Color.White,
    primaryContainer = Primary10,
    secondary        = Color(0xFF14B8A6),
    onSecondary      = Color.White,
    background       = BgDark,
    onBackground     = TextPrimD,
    surface          = SurfaceDark,
    onSurface        = TextPrimD,
    surfaceVariant   = Surface2Dark,
    onSurfaceVariant = TextSecD,
    outline          = BorderDark,
    error            = ErrorDarkFg,
    onError          = Color.White,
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
