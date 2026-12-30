package com.pccommand.center

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.inputmethod.EditorInfo
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var setupContainer: LinearLayout
    private lateinit var errorContainer: LinearLayout
    private lateinit var serverUrlInput: EditText
    private lateinit var scanQrButton: Button
    private lateinit var connectButton: Button
    private lateinit var setupStatusText: TextView
    private lateinit var errorDetailText: TextView
    private lateinit var retryButton: Button
    private lateinit var errorScanQrButton: Button
    private lateinit var changeServerButton: Button

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }
    private var currentServerUrl: String = ""

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            openScannerActivity()
        } else {
            showSetupScreen()
            setupStatusText.setTextColor(Color.parseColor("#FF6464"))
            setupStatusText.text = "Camera permission denied. Allow Camera in Android Settings or enter your PC address below."
        }
    }

    private val qrScannerLauncher = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents?.trim()
        if (contents.isNullOrEmpty()) {
            showSetupScreen()
            setupStatusText.setTextColor(Color.parseColor("#A1A1AA"))
            setupStatusText.text = "QR scan cancelled. Try again or enter your PC address below."
            return@registerForActivityResult
        }
        val targetUrl = parseDeepLinkOrUrl(contents)
        showSetupScreen()
        if (targetUrl.isNotEmpty()) {
            serverUrlInput.setText(targetUrl)
            verifyAndConnect(targetUrl)
        } else {
            setupStatusText.setTextColor(Color.parseColor("#FF6464"))
            setupStatusText.text = "Scanned QR code is not a valid PC Command Center link: $contents"
        }
    }

    companion object {
        private const val PREFS_NAME = "pccc_prefs"
        private const val KEY_SERVER_URL = "server_url"
        private const val DEFAULT_PORT = 3000
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.remoteWebView)
        setupContainer = findViewById(R.id.setupContainer)
        errorContainer = findViewById(R.id.errorContainer)
        serverUrlInput = findViewById(R.id.serverUrlInput)
        scanQrButton = findViewById(R.id.scanQrButton)
        connectButton = findViewById(R.id.connectButton)
        setupStatusText = findViewById(R.id.setupStatusText)
        errorDetailText = findViewById(R.id.errorDetailText)
        retryButton = findViewById(R.id.retryButton)
        errorScanQrButton = findViewById(R.id.errorScanQrButton)
        changeServerButton = findViewById(R.id.changeServerButton)

        configureWebView()
        setupBackNavigation()

        scanQrButton.setOnClickListener { launchQrScanner() }
        errorScanQrButton.setOnClickListener { launchQrScanner() }
        connectButton.setOnClickListener { verifyAndConnect(serverUrlInput.text.toString()) }
        serverUrlInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                verifyAndConnect(serverUrlInput.text.toString())
                true
            } else {
                false
            }
        }

        retryButton.setOnClickListener {
            if (currentServerUrl.isNotEmpty()) {
                loadRemote(currentServerUrl)
            } else {
                showSetupScreen()
            }
        }

        changeServerButton.setOnClickListener { showSetupScreen() }

        if (handleIncomingIntent(intent)) {
            return
        }

        val savedUrl = prefs.getString(KEY_SERVER_URL, "") ?: ""
        if (savedUrl.isNotEmpty()) {
            currentServerUrl = savedUrl
            serverUrlInput.setText(savedUrl)
            loadRemote(savedUrl)
        } else {
            showSetupScreen()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun launchQrScanner() {
        val hasCameraPermission = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
        if (hasCameraPermission) {
            openScannerActivity()
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun openScannerActivity() {
        try {
            val options = ScanOptions().apply {
                setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                setPrompt("Point your camera at the QR code on /admin")
                setCameraId(0)
                setBeepEnabled(false)
                setOrientationLocked(true)
                setBarcodeImageEnabled(false)
                setTimeout(60000)
            }
            qrScannerLauncher.launch(options)
        } catch (e: Exception) {
            showSetupScreen()
            setupStatusText.setTextColor(Color.parseColor("#FF6464"))
            setupStatusText.text = "Could not open QR scanner: ${e.localizedMessage ?: "Unknown error"}"
        }
    }

    private fun parseDeepLinkOrUrl(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return ""
        return try {
            val uri = Uri.parse(trimmed)
            if (uri.scheme.equals("pccc", ignoreCase = true)) {
                val targetBase = uri.getQueryParameter("url")?.trim().orEmpty()
                val code = uri.getQueryParameter("code")?.filter { it.isDigit() }?.take(6).orEmpty()
                if (targetBase.isEmpty()) return ""
                val normalizedBase = baseOriginOf(normalizeServerUrl(targetBase))
                if (normalizedBase.isEmpty()) return ""
                if (code.length == 6) "$normalizedBase/?code=$code" else normalizedBase
            } else {
                normalizeServerUrl(trimmed)
            }
        } catch (_: Exception) {
            normalizeServerUrl(trimmed)
        }
    }

    private fun handleIncomingIntent(incoming: Intent?): Boolean {
        if (incoming?.action != Intent.ACTION_VIEW) return false
        val data = incoming.dataString ?: return false
        val targetUrl = parseDeepLinkOrUrl(data)
        if (targetUrl.isEmpty()) return false
        serverUrlInput.setText(targetUrl)
        showSetupScreen()
        verifyAndConnect(targetUrl)
        return true
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.setBackgroundColor(Color.parseColor("#050507"))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }

        webView.addJavascriptInterface(AndroidBridge(), "AndroidApp")
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (errorContainer.visibility != View.VISIBLE && setupContainer.visibility != View.VISIBLE) {
                    webView.visibility = View.VISIBLE
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    val desc = error?.description?.toString() ?: "Network error"
                    runOnUiThread { showErrorScreen("Could not reach $currentServerUrl ($desc)") }
                }
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.visibility == View.VISIBLE) {
                    webView.evaluateJavascript(
                        "(function(){ return window.__pcccCloseTopModal ? window.__pcccCloseTopModal() : false; })()"
                    ) { result ->
                        if (result == "true") return@evaluateJavascript
                        if (webView.canGoBack()) {
                            webView.goBack()
                        } else {
                            finish()
                        }
                    }
                } else {
                    finish()
                }
            }
        })
    }

    private fun normalizeServerUrl(raw: String): String {
        var url = raw.trim()
        if (url.isEmpty()) return ""
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            val lower = url.lowercase()
            val isIpOrLocal = lower.matches(Regex("""^(\d{1,3}\.){3}\d{1,3}(:\d+)?(/.*)?$""")) ||
                lower.startsWith("localhost") ||
                lower.contains(".local")
            val isLikelyHttpsDomain = lower.contains(".trycloudflare.com") ||
                lower.contains(".ngrok") ||
                lower.contains(".ts.net") ||
                (!isIpOrLocal && lower.contains(".") && !lower.contains(":"))
            url = if (isLikelyHttpsDomain) "https://$url" else "http://$url"
        }
        return try {
            val parsed = URL(url)
            val isIpOrLocal = parsed.host.matches(Regex("""^(\d{1,3}\.){3}\d{1,3}$""")) ||
                parsed.host.equals("localhost", ignoreCase = true) ||
                parsed.host.endsWith(".local", ignoreCase = true)
            val port = if (parsed.port != -1) {
                parsed.port
            } else if (parsed.protocol == "https" || !isIpOrLocal) {
                -1
            } else {
                DEFAULT_PORT
            }
            val portPart = if (port != -1) ":$port" else ""
            val queryPart = if (!parsed.query.isNullOrEmpty()) "?${parsed.query}" else ""
            "${parsed.protocol}://${parsed.host}$portPart$queryPart"
        } catch (_: Exception) {
            ""
        }
    }

    private fun baseOriginOf(fullUrl: String): String {
        return try {
            val parsed = URL(fullUrl)
            val portPart = if (parsed.port != -1) ":${parsed.port}" else ""
            "${parsed.protocol}://${parsed.host}$portPart"
        } catch (_: Exception) {
            fullUrl.trimEnd('/')
        }
    }

    private fun verifyAndConnect(rawInput: String) {
        val normalized = normalizeServerUrl(rawInput)
        if (normalized.isEmpty()) {
            setupStatusText.text = "Enter a tunnel URL, Tailscale address, or local IP (e.g., 192.168.1.7:3000)"
            return
        }

        connectButton.isEnabled = false
        connectButton.text = "Checking PC…"
        setupStatusText.setTextColor(Color.parseColor("#A1A1AA"))
        setupStatusText.text = "Testing connection to ${baseOriginOf(normalized)}…"

        ioExecutor.execute {
            val healthUrl = "${baseOriginOf(normalized)}/api/health"
            var ok = false
            var pcName = ""
            var errMsg = ""

            try {
                val conn = (URL(healthUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                    instanceFollowRedirects = true
                    requestMethod = "GET"
                }
                if (conn.responseCode in 200..299) {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val json = JSONObject(body)
                    ok = json.optBoolean("ok", true)
                    pcName = json.optString("pcName", "PC")
                } else {
                    errMsg = "Server returned HTTP ${conn.responseCode}"
                }
                conn.disconnect()
            } catch (e: Exception) {
                errMsg = e.localizedMessage ?: "Connection refused"
            }

            runOnUiThread {
                connectButton.isEnabled = true
                connectButton.text = "Connect Manually"
                if (ok) {
                    val originToSave = baseOriginOf(normalized)
                    prefs.edit().putString(KEY_SERVER_URL, originToSave).apply()
                    currentServerUrl = originToSave
                    setupStatusText.text = if (pcName.isNotEmpty()) "Found $pcName!" else ""
                    loadRemote(normalized)
                } else {
                    setupStatusText.setTextColor(Color.parseColor("#FF6464"))
                    setupStatusText.text = "Cannot reach PC ($errMsg). Check your URL, Tailscale, or Wi-Fi."
                }
            }
        }
    }

    private fun loadRemote(url: String) {
        setupContainer.visibility = View.GONE
        errorContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
        webView.loadUrl(url)
    }

    private fun showSetupScreen() {
        webView.visibility = View.GONE
        errorContainer.visibility = View.GONE
        setupContainer.visibility = View.VISIBLE
        setupStatusText.text = ""
        serverUrlInput.setText(currentServerUrl)
        serverUrlInput.requestFocus()
    }

    private fun showErrorScreen(message: String) {
        webView.visibility = View.GONE
        setupContainer.visibility = View.GONE
        errorContainer.visibility = View.VISIBLE
        errorDetailText.text = "$message\n\nMake sure PC Command Center is running and your tunnel URL, Tailscale, or Wi-Fi is reachable."
    }

    private fun vibrateDevice(ms: Long) {
        val duration = ms.coerceIn(5L, 80L)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            vm?.defaultVibrator?.vibrate(
                VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE)
            )
        } else {
            @Suppress("DEPRECATION")
            val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v?.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                v?.vibrate(duration)
            }
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun vibrate(ms: Int) {
            runOnUiThread { vibrateDevice(ms.toLong()) }
        }

        @JavascriptInterface
        fun changeServer() {
            runOnUiThread { showSetupScreen() }
        }

        @JavascriptInterface
        fun scanQr() {
            runOnUiThread { launchQrScanner() }
        }

        @JavascriptInterface
        fun getVersion(): String = "2.1.0"
    }

    override fun onDestroy() {
        ioExecutor.shutdownNow()
        webView.destroy()
        super.onDestroy()
    }
}
