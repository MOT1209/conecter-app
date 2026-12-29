package com.alking.wasl.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.alking.wasl.R

/** The site's and the desktop app's typeface. */
private val Plex = FontFamily(
    Font(R.font.plex_arabic_regular, FontWeight.Normal),
    Font(R.font.plex_arabic_medium, FontWeight.Medium),
    Font(R.font.plex_arabic_semibold, FontWeight.SemiBold),
    Font(R.font.plex_arabic_bold, FontWeight.Bold),
)

val AppTypography = Typography(
    displayLarge   = TextStyle(fontFamily = Plex, fontWeight = FontWeight.Bold,       fontSize = 28.sp, lineHeight = 35.sp),
    headlineLarge  = TextStyle(fontFamily = Plex, fontWeight = FontWeight.Bold,       fontSize = 24.sp, lineHeight = 31.sp),
    headlineMedium = TextStyle(fontFamily = Plex, fontWeight = FontWeight.SemiBold,   fontSize = 20.sp, lineHeight = 27.sp),
    headlineSmall  = TextStyle(fontFamily = Plex, fontWeight = FontWeight.SemiBold,   fontSize = 16.sp, lineHeight = 22.sp),
    bodyLarge      = TextStyle(fontFamily = Plex, fontWeight = FontWeight.Normal,     fontSize = 16.sp, lineHeight = 24.sp),
    bodyMedium     = TextStyle(fontFamily = Plex, fontWeight = FontWeight.Normal,     fontSize = 14.sp, lineHeight = 21.sp),
    bodySmall      = TextStyle(fontFamily = Plex, fontWeight = FontWeight.Normal,     fontSize = 13.sp, lineHeight = 19.sp),
    labelLarge     = TextStyle(fontFamily = Plex, fontWeight = FontWeight.SemiBold,   fontSize = 14.sp, lineHeight = 20.sp),
    labelMedium    = TextStyle(fontFamily = Plex, fontWeight = FontWeight.Medium,     fontSize = 12.sp, lineHeight = 17.sp),
    labelSmall     = TextStyle(fontFamily = Plex, fontWeight = FontWeight.Normal,     fontSize = 11.sp, lineHeight = 15.sp),
)
