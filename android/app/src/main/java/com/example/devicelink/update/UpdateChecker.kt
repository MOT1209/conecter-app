package com.example.devicelink.update

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.util.Log
import androidx.core.content.FileProvider
import com.example.devicelink.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

private const val TAG = "UpdateChecker"

/** Public releases repo — the source repo is private, binaries live here. */
private const val LATEST_RELEASE_API =
    "https://api.github.com/repos/MOT1209/wasl-releases/releases/latest"

data class AvailableUpdate(
    val version: String,
    val notes: String,
    val apkUrl: String,
)

/**
 * Ask GitHub whether a newer signed APK has been published.
 *
 * Android will not install an update silently outside the Play Store, so this
 * only *finds* the update — the user still confirms the install, and the new
 * APK must carry the same signing key as the installed one.
 */
suspend fun fetchLatestRelease(): AvailableUpdate? = withContext(Dispatchers.IO) {
    runCatching {
        val conn = (URL(LATEST_RELEASE_API).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            setRequestProperty("Accept", "application/vnd.github+json")
            connectTimeout = 10_000
            readTimeout = 10_000
        }
        val body = conn.inputStream.bufferedReader().use { it.readText() }
        conn.disconnect()

        val json = JSONObject(body)
        val tag = json.getString("tag_name").removePrefix("v")
        if (!isNewerVersion(tag, BuildConfig.VERSION_NAME)) return@runCatching null

        val assets = json.getJSONArray("assets")
        var apkUrl: String? = null
        for (i in 0 until assets.length()) {
            val asset = assets.getJSONObject(i)
            val name = asset.getString("name")
            if (name.endsWith(".apk", ignoreCase = true)) {
                apkUrl = asset.getString("browser_download_url")
                break
            }
        }
        apkUrl?.let {
            AvailableUpdate(
                version = tag,
                notes = json.optString("body").take(300),
                apkUrl = it,
            )
        }
    }.onFailure { Log.w(TAG, "تعذّر فحص التحديثات", it) }.getOrNull()
}

/** Semantic-ish comparison: true when [candidate] is strictly newer. */
internal fun isNewerVersion(candidate: String, current: String): Boolean {
    fun parts(v: String) = v.trim().split('.', '-').mapNotNull { it.toIntOrNull() }
    val a = parts(candidate)
    val b = parts(current)
    for (i in 0 until maxOf(a.size, b.size)) {
        val x = a.getOrElse(i) { 0 }
        val y = b.getOrElse(i) { 0 }
        if (x != y) return x > y
    }
    return false
}

/**
 * Download the APK with the system DownloadManager. The caller opens the
 * returned id's file with [installDownloadedApk] once the download completes.
 */
fun startApkDownload(context: Context, update: AvailableUpdate): Long {
    val fileName = "wasl-${update.version}.apk"
    // Clear a stale copy so a half-finished download is never installed.
    File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), fileName).delete()

    val request = DownloadManager.Request(Uri.parse(update.apkUrl))
        .setTitle("تحديث وصل ${update.version}")
        .setDescription("جارٍ تنزيل التحديث…")
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName)
        .setMimeType("application/vnd.android.package-archive")

    val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    return dm.enqueue(request)
}

/** Hand the downloaded APK to the system installer. */
fun installDownloadedApk(context: Context, version: String) {
    val file = File(
        context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
        "wasl-$version.apk"
    )
    if (!file.exists()) {
        Log.e(TAG, "ملف التحديث غير موجود: ${file.absolutePath}")
        return
    }

    val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", file)
    val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    context.startActivity(intent)
}
