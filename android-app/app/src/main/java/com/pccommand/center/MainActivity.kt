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
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.NetworkInterface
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
    private lateinit var wakePcButton: Button
    private lateinit var retryButton: Button
    private lateinit var errorScanQrButton: Button
    private lateinit var changeServerButton: Button

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val wakeExecutor = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }
    private var currentServerUrl: String = ""
    @Volatile
    private var isWakePolling = false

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
        private const val KEY_WOL_MAC = "wol_mac"
        private const val KEY_WOL_BROADCAST = "wol_broadcast"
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
        wakePcButton = findViewById(R.id.wakePcButton)
        retryButton = findViewById(R.id.retryButton)
        errorScanQrButton = findViewById(R.id.errorScanQrButton)
        changeServerButton = findViewById(R.id.changeServerButton)

        configureWebView()
        setupBackNavigation()

        scanQrButton.setOnClickListener { launchQrScanner() }
        errorScanQrButton.setOnClickListener { launchQrScanner() }
        wakePcButton.setOnClickListener {
            vibrateDevice(22)
            triggerWakeOnLan(fromNativeErrorScreen = true)
        }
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
        isWakePolling = false
        setupContainer.visibility = View.GONE
        errorContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
        webView.loadUrl(url)
    }

    private fun showSetupScreen() {
        isWakePolling = false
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
        val savedMac = prefs.getString(KEY_WOL_MAC, "").orEmpty()
        if (savedMac.isNotEmpty()) {
            wakePcButton.visibility = View.VISIBLE
            wakePcButton.isEnabled = true
            wakePcButton.text = "Wake PC"
            errorDetailText.text = "$message\n\nIf your PC is asleep, tap Wake PC (uses Wake-on-LAN on your Wi-Fi: $savedMac)."
        } else {
            wakePcButton.visibility = View.GONE
            errorDetailText.text = "$message\n\nMake sure PC Command Center is running and your tunnel URL, Tailscale, or Wi-Fi is reachable."
        }
    }

    private fun parseMacBytes(mac: String): ByteArray? {
        val hex = mac.replace(Regex("[^a-fA-F0-9]"), "")
        if (hex.length != 12) return null
        if (hex.equals("000000000000", true) || hex.equals("FFFFFFFFFFFF", true)) return null
        return ByteArray(6) { idx ->
            hex.substring(idx * 2, idx * 2 + 2).toInt(16).toByte()
        }
    }

    private fun collectBroadcastAddresses(savedBroadcast: String): Set<String> {
        val targets = linkedSetOf<String>()
        if (savedBroadcast.isNotEmpty() && savedBroadcast != "null") {
            targets.add(savedBroadcast)
        }
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                for (addr in iface.interfaceAddresses) {
                    val bcast = addr.broadcast?.hostAddress
                    if (!bcast.isNullOrEmpty() && !bcast.contains(":")) {
                        targets.add(bcast)
                    }
                }
            }
        } catch (_: Exception) {
            // Fall back to global broadcast
        }
        targets.add("255.255.255.255")
        return targets
    }

    private fun notifyWebWakeResult(ok: Boolean, message: String) {
        val safeMsg = JSONObject.quote(message)
        runOnUiThread {
            if (webView.visibility == View.VISIBLE) {
                webView.evaluateJavascript(
                    "if (window.__pcccOnWakeResult) window.__pcccOnWakeResult($ok, $safeMsg);",
                    null
                )
            }
        }
    }

    private fun checkServerHealthy(origin: String): Boolean {
        if (origin.isEmpty()) return false
        return try {
            val conn = (URL("$origin/api/health").openConnection() as HttpURLConnection).apply {
                connectTimeout = 1800
                readTimeout = 1800
                instanceFollowRedirects = true
                requestMethod = "GET"
            }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..299
        } catch (_: Exception) {
            false
        }
    }

    private fun triggerWakeOnLan(fromNativeErrorScreen: Boolean) {
        val savedMac = prefs.getString(KEY_WOL_MAC, "").orEmpty()
        val macBytes = parseMacBytes(savedMac)
        if (macBytes == null) {
            val msg = "No PC MAC address saved yet. Connect once while your PC is awake first."
            if (fromNativeErrorScreen) {
                errorDetailText.text = msg
            } else {
                notifyWebWakeResult(false, msg)
            }
            return
        }

        val savedBroadcast = prefs.getString(KEY_WOL_BROADCAST, "255.255.255.255").orEmpty()
        if (fromNativeErrorScreen) {
            wakePcButton.isEnabled = false
            wakePcButton.text = "Sending Wake Signal…"
            errorDetailText.text = "Sending Wake-on-LAN packets to $savedMac…"
        }

        isWakePolling = true
        wakeExecutor.execute {
            val magicPacket = ByteArray(6 + 16 * 6)
            for (i in 0 until 6) magicPacket[i] = 0xFF.toByte()
            for (i in 1..16) {
                System.arraycopy(macBytes, 0, magicPacket, i * 6, 6)
            }

            val targets = collectBroadcastAddresses(savedBroadcast)
            val ports = intArrayOf(9, 7)
            var sentCount = 0

            try {
                DatagramSocket().use { socket ->
                    socket.broadcast = true
                    repeat(3) { attempt ->
                        for (ip in targets) {
                            val inet = try {
                                InetAddress.getByName(ip)
                            } catch (_: Exception) {
                                continue
                            }
                            for (port in ports) {
                                try {
                                    socket.send(DatagramPacket(magicPacket, magicPacket.size, inet, port))
                                    sentCount += 1
                                } catch (_: Exception) {
                                    // Continue sending to remaining targets
                                }
                            }
                        }
                        if (attempt < 2) Thread.sleep(150)
                    }
                }
            } catch (e: Exception) {
                isWakePolling = false
                val err = "Wake failed (${e.localizedMessage ?: "Wi-Fi broadcast unavailable"})."
                runOnUiThread {
                    if (fromNativeErrorScreen) {
                        wakePcButton.isEnabled = true
                        wakePcButton.text = "Wake PC"
                        errorDetailText.text = err
                    } else {
                        notifyWebWakeResult(false, err)
                    }
                }
                return@execute
            }

            if (sentCount == 0) {
                isWakePolling = false
                val err = "Could not send Wake-on-LAN packet. Make sure your phone is on the same Wi-Fi."
                runOnUiThread {
                    if (fromNativeErrorScreen) {
                        wakePcButton.isEnabled = true
                        wakePcButton.text = "Wake PC"
                        errorDetailText.text = err
                    } else {
                        notifyWebWakeResult(false, err)
                    }
                }
                return@execute
            }

            runOnUiThread {
                if (fromNativeErrorScreen) {
                    wakePcButton.text = "Waiting for PC…"
                    errorDetailText.text = "Wake signal sent to $savedMac! Waiting for your PC to wake up…"
                } else {
                    notifyWebWakeResult(true, "Wake signal sent to PC! Waiting for it to wake up…")
                }
            }

            // Poll /api/health every 2s for up to 30s when waking from offline screen
            if (fromNativeErrorScreen && currentServerUrl.isNotEmpty()) {
                var woke = false
                for (i in 0 until 15) {
                    if (!isWakePolling) break
                    try {
                        Thread.sleep(2000)
                    } catch (_: InterruptedException) {
                        break
                    }
                    if (checkServerHealthy(currentServerUrl)) {
                        woke = true
                        break
                    }
                }
                isWakePolling = false
                runOnUiThread {
                    if (woke) {
                        loadRemote(currentServerUrl)
                    } else if (errorContainer.visibility == View.VISIBLE) {
                        wakePcButton.isEnabled = true
                        wakePcButton.text = "Wake PC"
                        errorDetailText.text = "Wake packet sent, but your PC hasn't answered yet. Check that Wake-on-LAN is enabled in BIOS and Windows Device Manager, and that your phone is on the same Wi-Fi."
                    }
                }
            } else {
                isWakePolling = false
            }
        }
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
        fun saveWolInfo(mac: String, broadcast: String) {
            if (parseMacBytes(mac) == null) return
            val cleanMac = mac.trim().uppercase()
            val cleanBroadcast = if (broadcast.isNotBlank()) broadcast.trim() else "255.255.255.255"
            prefs.edit()
                .putString(KEY_WOL_MAC, cleanMac)
                .putString(KEY_WOL_BROADCAST, cleanBroadcast)
                .apply()
        }

        @JavascriptInterface
        fun clearWolInfo() {
            prefs.edit()
                .remove(KEY_WOL_MAC)
                .remove(KEY_WOL_BROADCAST)
                .apply()
        }

        @JavascriptInterface
        fun hasWolInfo(): Boolean = !prefs.getString(KEY_WOL_MAC, "").isNullOrEmpty()

        @JavascriptInterface
        fun wakePc() {
            runOnUiThread { triggerWakeOnLan(fromNativeErrorScreen = false) }
        }

        @JavascriptInterface
        fun getVersion(): String = "2.2.0"
    }

    override fun onDestroy() {
        isWakePolling = false
        ioExecutor.shutdownNow()
        wakeExecutor.shutdownNow()
        webView.destroy()
        super.onDestroy()
    }
}
