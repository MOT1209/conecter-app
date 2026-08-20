package com.example.devicelink.theme

import androidx.compose.ui.graphics.Color

/* ── Brand Accent (Cyan-Teal) ── */
val Accent          = Color(0xFF00BFA5)
val AccentDim       = Color(0xFF007F6E)
val AccentGlow      = Color(0x2600BFA5)
val AccentLight     = Color(0xFF009E89)  // light mode version

/* ── Light Mode ── */
val BgLight         = Color(0xFFF1F5FB)
val SurfaceLight    = Color(0xFFFFFFFF)
val Surface2Light   = Color(0xFFE4ECF7)
val BorderLight     = Color(0xFFC8D6E8)
val TextPrimL       = Color(0xFF0B1120)
val TextSecL        = Color(0xFF3A5070)
val TextDisL        = Color(0xFF7A94B0)

/* ── Dark Mode ── */
val BgDark          = Color(0xFF0B1120)
val SurfaceDark     = Color(0xFF131D30)
val Surface2Dark    = Color(0xFF1E2D48)
val BorderDark      = Color(0xFF253550)
val TextPrimD       = Color(0xFFE2E8F4)
val TextSecD        = Color(0xFF8CA0BC)
val TextDisD        = Color(0xFF4E6280)

/* ── Semantic ── */
val Success         = Color(0xFF22C55E)
val SuccessFg       = Color(0xFF22C55E)
val SuccessLight    = Color(0x2222C55E)
val SuccessDark     = Color(0x2222C55E)
val SuccessDarkFg   = Color(0xFF22C55E)

val Warning         = Color(0xFFF59E0B)
val WarningLight    = Color(0x22F59E0B)
val WarningDark     = Color(0x22F59E0B)
val WarningDarkFg   = Color(0xFFF59E0B)

val Error           = Color(0xFFEF4444)
val ErrorLight      = Color(0x22EF4444)
val ErrorDark       = Color(0x22EF4444)
val ErrorDarkFg     = Color(0xFFEF4444)

val Info            = Color(0xFF60A5FA)
val InfoLight       = Color(0x2260A5FA)
val InfoDark        = Color(0x2260A5FA)
val InfoDarkFg      = Color(0xFF60A5FA)

/* ── Legacy aliases (used in existing screens) ── */
val Primary         = Accent
val PrimaryHover    = AccentDim
val Primary10       = AccentGlow
val Secondary       = Accent
val PurpleAccent    = Accent  // was purple, now unified to accent teal
