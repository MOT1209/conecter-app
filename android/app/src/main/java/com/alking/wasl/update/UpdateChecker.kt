package com.alking.wasl.update

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.util.Log
import androidx.core.content.FileProvider
import com.alking.wasl.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

private const val TAG = "UpdateChecker"

/** Releases are published in the source repo, which must stay public for this to work. */
private const val LATEST_RELEASE_API =
    "https://api.github.com/repos/MOT1209/conecter-app/releases/latest"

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
                notes = plainNotes(json.optString("body")),
                apkUrl = it,
            )
        }
    }.onFailure { Log.w(TAG, "تعذّر فحص التحديثات", it) }.getOrNull()
}

/** Release notes are written for GitHub's page; the dialog shows plain text. */
internal fun plainNotes(body: String): String = body
    .replace(Regex("<[^>]*>"), "")
    .replace(Regex("(?m)^#+[ \\t]*"), "")
    .replace("**", "")
    .replace("\r", "")
    .replace(Regex("\n{3,}"), "\n\n")
    .trim()
    .take(300)

/**
 * Semver-ish comparison: true when [candidate] is strictly newer than [current].
 *
 * A pre-release ranks *below* the release with the same numbers, so
 * `1.2.0-rc1` is older than `1.2.0` (the previous version split on both `.` and
 * `-`, which made `1.2.0-rc1` parse as `[1,2,0,1]` and wrongly outrank `1.2.0`).
 * Pre-release identifiers themselves compare left to right, numerically when
 * both sides are numbers.
 */
internal fun isNewerVersion(candidate: String, current: String): Boolean {
    fun split(v: String): Pair<List<Int>, List<String>> {
        val t = v.trim().removePrefix("v")
        val dash = t.indexOf('-')
        val core = (if (dash >= 0) t.substring(0, dash) else t)
            .split('.').map { it.toIntOrNull() ?: 0 }
        val pre = if (dash >= 0) t.substring(dash + 1).split('.', '+') else emptyList()
        return core to pre
    }
    val (aCore, aPre) = split(candidate)
    val (bCore, bPre) = split(current)

    for (i in 0 until maxOf(aCore.size, bCore.size)) {
        val x = aCore.getOrElse(i) { 0 }
        val y = bCore.getOrElse(i) { 0 }
        if (x != y) return x > y
    }
    // Same release numbers: a build with no pre-release tag wins.
    if (aPre.isEmpty() != bPre.isEmpty()) return bPre.isNotEmpty()
    for (i in 0 until maxOf(aPre.size, bPre.size)) {
        val x = aPre.getOrNull(i) ?: return false
        val y = bPre.getOrNull(i) ?: return true
        if (x != y) {
            val xn = x.toIntOrNull()
            val yn = y.toIntOrNull()
            return if (xn != null && yn != null) xn > yn else x > y
        }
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

/** Terminal state of a [startApkDownload] job. */
enum class DownloadOutcome { SUCCESS, FAILED }

/**
 * Suspend until the DownloadManager job [id] finishes, polling its status.
 * Keeps every `DownloadManager` detail in this file, next to [startApkDownload]
 * and [installDownloadedApk], instead of in the view-model.
 */
suspend fun awaitDownload(context: Context, id: Long): DownloadOutcome =
    withContext(Dispatchers.IO) {
        val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        while (true) {
            kotlinx.coroutines.delay(1_000)
            val status = dm.query(DownloadManager.Query().setFilterById(id))?.use { c ->
                if (!c.moveToFirst()) null
                else c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            } ?: return@withContext DownloadOutcome.FAILED

            when (status) {
                DownloadManager.STATUS_SUCCESSFUL -> return@withContext DownloadOutcome.SUCCESS
                DownloadManager.STATUS_FAILED -> return@withContext DownloadOutcome.FAILED
            }
        }
        @Suppress("UNREACHABLE_CODE") DownloadOutcome.FAILED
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
