package com.alking.wasl.internet

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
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
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.activity.result.contract.ActivityResultContracts.TakePicture
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.alking.wasl.BuildConfig
import com.alking.wasl.InternetForegroundService
import com.alking.wasl.TransferForegroundService
import java.io.File

/**
 * Sending over the internet: Wasl's web version inside the app, so the app talks
 * to every device the site does and never falls behind its protocol. This adds
 * what a page cannot do in a WebView: picking and saving files, the microphone,
 * and staying alive in the background while something is moving.
 */
class InternetActivity : ComponentActivity() {
    private val site: Uri = Uri.parse(BuildConfig.SITE_URL)
    private lateinit var root: FrameLayout
    private lateinit var problem: View
    private lateinit var loading: View
    private var web: WebView? = null
    private var bridge: WebBridge? = null
    private var busy = false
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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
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
        openSite()
    }

    override fun onDestroy() {
        closeSite()
        super.onDestroy()
    }

    // ── The page ─────────────────────────────────────────────────────────────

    @SuppressLint("SetJavaScriptEnabled") // our own site only; see shouldOverrideUrlLoading
    private fun openSite() {
        closeSite()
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
        bridge = WebBridge(this, view, site, ::share, ::setBusy)
        root.addView(view, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        web = view
        view.loadUrl(site.toString())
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

        override fun onPageFinished(view: WebView, url: String) {
            loading.visibility = View.GONE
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
            setOnClickListener { openSite() }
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
}
