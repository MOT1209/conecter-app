package com.alking.wasl.data

import android.content.Context
import android.os.Build
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Durable user preferences. The settings screen used to hold everything in
 * `remember` state, so nothing survived navigation and nothing changed the
 * app's behaviour; every value here is persisted and read by real code paths.
 */
class SettingsRepository(context: Context) {

    private val prefs = context.applicationContext
        .getSharedPreferences("wasl_settings", Context.MODE_PRIVATE)

    private val _darkTheme = MutableStateFlow(prefs.getBoolean(KEY_DARK, false))
    val darkTheme: StateFlow<Boolean> = _darkTheme.asStateFlow()

    private val _autoDiscover = MutableStateFlow(prefs.getBoolean(KEY_AUTO_DISCOVER, true))
    val autoDiscover: StateFlow<Boolean> = _autoDiscover.asStateFlow()

    private val _clipboardSync = MutableStateFlow(prefs.getBoolean(KEY_CLIPBOARD, true))
    val clipboardSync: StateFlow<Boolean> = _clipboardSync.asStateFlow()

    private val _deviceName = MutableStateFlow(
        prefs.getString(KEY_DEVICE_NAME, null) ?: defaultDeviceName()
    )
    val deviceName: StateFlow<String> = _deviceName.asStateFlow()

    fun setDarkTheme(value: Boolean) = put(KEY_DARK, value, _darkTheme)
    fun setAutoDiscover(value: Boolean) = put(KEY_AUTO_DISCOVER, value, _autoDiscover)
    fun setClipboardSync(value: Boolean) = put(KEY_CLIPBOARD, value, _clipboardSync)

    fun setDeviceName(value: String) {
        val clean = value.trim().ifBlank { defaultDeviceName() }.take(40)
        prefs.edit().putString(KEY_DEVICE_NAME, clean).apply()
        _deviceName.value = clean
    }

    /** True only the very first time the app runs, to gate onboarding. */
    fun consumeFirstRun(): Boolean {
        val first = prefs.getBoolean(KEY_FIRST_RUN, true)
        if (first) prefs.edit().putBoolean(KEY_FIRST_RUN, false).apply()
        return first
    }

    private fun put(key: String, value: Boolean, flow: MutableStateFlow<Boolean>) {
        prefs.edit().putBoolean(key, value).apply()
        flow.value = value
    }

    private fun defaultDeviceName(): String = Build.MODEL ?: "Android"

    private companion object {
        const val KEY_DARK = "dark_theme"
        const val KEY_AUTO_DISCOVER = "auto_discover"
        const val KEY_CLIPBOARD = "clipboard_sync"
        const val KEY_DEVICE_NAME = "device_name"
        const val KEY_FIRST_RUN = "first_run"
    }
}
