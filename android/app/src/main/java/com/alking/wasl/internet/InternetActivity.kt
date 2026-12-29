package com.alking.wasl.internet

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.activity.result.contract.ActivityResultContracts.TakePicture
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.alking.wasl.BuildConfig
import com.alking.wasl.InternetForegroundService
import com.alking.wasl.R
import com.alking.wasl.TransferForegroundService
import com.alking.wasl.data.SettingsRepository
import java.io.File

/**
 * Sending over the internet: Wasl's web version inside the app, so the app talks
 * to every device the site does and never falls behind its protocol. This adds
 * what a page cannot do in a WebView: picking and saving files, the microphone,
 * and staying alive in the background while something is moving.
 *
 * It also opens the site's links, and takes what other apps share.
 */
class InternetActivity : ComponentActivity() {
    private val site: Uri = Uri.parse(BuildConfig.SITE_URL)
    private lateinit var root: FrameLayout
    private lateinit var problem: View
    private lateinit var loading: View
    private var web: WebView? = null
    private var bridge: WebBridge? = null
    private var busy = false
    /** The link being opened, to try it again if that fails. */
    private var wanted: String? = null
    private val shared by lazy { SharedItems(this) }
    private val main = Handler(Looper.getMainLooper())
    private val stopService = Runnable {
        TransferForegroundService.stop(applicationContext, InternetForegroundService::class.java)
    }

    private var picked: ValueCallback<Array<Uri>>? = null
    private var photo: Uri? = null
    private var microphone: PermissionRequest? = null

    private val pickFiles = registerForActivityResult(StartActivityForResult()) { result ->
        val data = result.data.takeIf { result.resultCode == RESULT_OK }
        val several = data?.clipData?.let { clip -> List(clip.itemCount) { clip.getItemAt(it).uri } }
        deliver(several ?: listOfNotNull(data?.data))
    }
    private val takePhoto = registerForActivityResult(TakePicture()) { taken ->
        deliver(listOfNotNull(photo.takeIf { taken }))
    }
    private val askCamera = registerForActivityResult(RequestPermission()) { granted ->
        if (granted) openCamera() else deliver(emptyList())
    }
    private val askMicrophone = registerForActivityResult(RequestPermission()) { granted ->
        microphone?.run { if (granted) grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else deny() }
        microphone = null
    }
    private val askStorage = registerForActivityResult(RequestPermission()) { /* saving reports a refusal */ }
    private val askNotifications = registerForActivityResult(RequestPermission()) { /* it works without */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val bars = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { SettingsRepository(this).darkTheme.value }
        enableEdgeToEdge(bars, bars)
        // A phone that sleeps drops the connection, and WebView has no wake lock.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        root = FrameLayout(this)
        problem = problemView()
        root.addView(problem, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        loading = ProgressBar(this)
        root.addView(loading, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.CENTER))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this) { leave() }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && !has(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
            askStorage.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !has(Manifest.permission.POST_NOTIFICATIONS)) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        // Recreated later, the intent is an old one that was dealt with already.
        if (savedInstanceState == null) shared.take(intent)
        openSite(if (savedInstanceState == null) connection(intent) else null)
    }

    /** Already open, and a link or something shared arrives. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (shared.take(intent)) { bridge?.deliverShared(); return }
        val connection = connection(intent) ?: return
        val open = {
            // Only the part after # changes, so the page stays and follows it.
            val page = web.takeIf { problem.visibility != View.VISIBLE }
            if (page == null) openSite(connection) else page.evaluateJavascript("location.hash = '$connection'", null)
        }
        if (!busy) { open(); return }
        AlertDialog.Builder(this)
            .setMessage("هناك نقل جارٍ. هل تريد إيقافه وفتح الرابط الجديد؟")
            .setPositiveButton("إيقاف وفتح الرابط") { _, _ -> open() }
            .setNegativeButton("متابعة النقل", null)
            .show()
    }

    /** What follows # in one of the site's links; null for anything else. */
    private fun connection(intent: Intent): String? {
        val url = intent.data ?: return null
        if (intent.action != Intent.ACTION_VIEW || !isSite(url)) return null
        return url.fragment?.takeIf { Regex("(g\\.)?[A-Za-z0-9_-]{22}").matches(it) }
    }

    override fun onDestroy() {
        closeSite()
        super.onDestroy()
    }

    // ── The page ─────────────────────────────────────────────────────────────

    @SuppressLint("SetJavaScriptEnabled") // our own site only; see shouldOverrideUrlLoading
    private fun openSite(connection: String?) {
        closeSite()
        wanted = connection
        problem.visibility = View.GONE
        loading.visibility = View.VISIBLE
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val view = WebView(this)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
        }
        view.webViewClient = Client()
        view.webChromeClient = Chrome()
        bridge = WebBridge(this, view, site, ::share, ::setBusy, ::notify, shared)
        root.addView(view, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        web = view
        // The site starts in the app's theme.
        val theme = if (SettingsRepository(this).darkTheme.value) "dark" else "light"
        view.setBackgroundColor(Color.parseColor(if (theme == "dark") "#0B1120" else "#F1F5FB"))
        root.setBackgroundColor(Color.parseColor(if (theme == "dark") "#0B1120" else "#F1F5FB"))
        view.loadUrl(site.buildUpon().path("/").appendQueryParameter("theme", theme).fragment(connection).build().toString())
    }

    private fun closeSite() {
        setBusy(false)
        bridge?.close()
        bridge = null
        web?.let { root.removeView(it); it.destroy() }
        web = null
    }

    private fun isSite(url: Uri) =
        url.scheme == site.scheme && url.host == site.host && url.port == site.port

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (isSite(request.url)) return false
            // A link someone sent: it belongs in the browser, never in here.
            if (request.hasGesture() && request.url.scheme in listOf("http", "https")) {
                start(Intent(Intent.ACTION_VIEW, request.url))
            }
            return true
        }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            if (isSite(request.url)) shared.open(request.url.path.orEmpty()) else null

        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            bridge?.forgetPage()
        }

        override fun onPageFinished(view: WebView, url: String) {
            loading.visibility = View.GONE
            if (problem.visibility != View.VISIBLE) wanted = null
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                view.visibility = View.GONE
                problem.visibility = View.VISIBLE
            }
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            closeSite()
            loading.visibility = View.GONE
            problem.visibility = View.VISIBLE
            return true // or the whole app would go with it
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowFileChooser(
            view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams,
        ): Boolean {
            deliver(emptyList()) // an unanswered one would block all later ones
            picked = callback
            if (params.isCaptureEnabled) {
                // Declaring the camera permission makes it required even for the camera app.
                if (has(Manifest.permission.CAMERA)) openCamera() else askCamera.launch(Manifest.permission.CAMERA)
                return true
            }
            val intent = Intent(Intent.ACTION_GET_CONTENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
            try {
                pickFiles.launch(intent)
            } catch (_: ActivityNotFoundException) {
                deliver(emptyList())
            }
            return true
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            if (!isSite(request.origin) || PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) {
                request.deny()
            } else if (has(Manifest.permission.RECORD_AUDIO)) {
                request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
            } else {
                microphone?.deny()
                microphone = request
                askMicrophone.launch(Manifest.permission.RECORD_AUDIO)
            }
        }
    }

    private fun deliver(files: List<Uri>) {
        picked?.onReceiveValue(files.toTypedArray().ifEmpty { null })
        picked = null
    }

    private fun openCamera() {
        val folder = File(cacheDir, "camera").apply { mkdirs() }
        val name = "Wasl_${System.currentTimeMillis()}.jpg"
        val uri = FileProvider.getUriForFile(this, "$packageName.updates", File(folder, name))
        photo = uri
        try {
            takePhoto.launch(uri)
        } catch (_: ActivityNotFoundException) {
            deliver(emptyList())
        }
    }

    // ── What the page asks for ───────────────────────────────────────────────

    private fun share(text: String) {
        start(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    }

    private fun setBusy(now: Boolean) {
        if (busy == now) return
        busy = now
        main.removeCallbacks(stopService)
        // Android kills an app that stops such a service before it has started,
        // which a small file would do.
        if (!now) { main.postDelayed(stopService, 3000); return }
        try {
            TransferForegroundService.start(this, "نقل ملفات جارٍ عبر الإنترنت", InternetForegroundService::class.java)
        } catch (_: IllegalStateException) {
            // Not allowed from the background; the transfer itself goes on.
        }
    }

    @SuppressLint("MissingPermission") // checked just before
    private fun notify(text: String) {
        val manager = NotificationManagerCompat.from(this)
        if (!manager.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel(CHANNEL, "الملفات الواردة", NotificationManager.IMPORTANCE_HIGH))
        }
        val back = PendingIntent.getActivity(this, 0, Intent(this, InternetActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        manager.notify(NOTIFICATION, NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(Color.parseColor("#009E89"))
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setContentIntent(back)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build())
    }

    // ── Around it ────────────────────────────────────────────────────────────

    private fun leave() {
        if (!busy) { finish(); return }
        AlertDialog.Builder(this)
            .setMessage("هناك نقل جارٍ. هل تريد إيقافه والخروج؟")
            .setPositiveButton("إيقاف وخروج") { _, _ -> finish() }
            .setNegativeButton("متابعة النقل", null)
            .show()
    }

    private fun problemView() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(Color.WHITE)
        visibility = View.GONE
        val space = (24 * resources.displayMetrics.density).toInt()
        setPadding(space, space, space, space)
        addView(TextView(context).apply {
            text = "تعذّر فتح وصل. تحقق من الإنترنت ثم حاول من جديد."
            textSize = 18f
            setTextColor(Color.BLACK)
            gravity = Gravity.CENTER
        }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        addView(Button(context).apply {
            text = "إعادة المحاولة"
            setOnClickListener { openSite(wanted) }
        }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = space })
    }

    private fun has(permission: String) =
        ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

    private fun start(intent: Intent) {
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "لا يوجد تطبيق يفتح هذا", Toast.LENGTH_LONG).show()
        }
    }

    private companion object {
        const val CHANNEL = "wasl_received"
        const val NOTIFICATION = 4233
    }
}
