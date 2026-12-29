package com.alking.wasl

import androidx.navigation3.runtime.NavKey
import kotlinx.serialization.Serializable

@Serializable data object Main        : NavKey
@Serializable data object Nearby      : NavKey
@Serializable data object Onboarding  : NavKey
@Serializable data object Discovery   : NavKey
@Serializable data object ManualCode  : NavKey
@Serializable data object QRScanner   : NavKey
@Serializable data object Transfer    : NavKey
@Serializable data object History     : NavKey
@Serializable data object AppSettings : NavKey
