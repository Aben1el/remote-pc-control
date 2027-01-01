package com.pccommand.center

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: View
    private lateinit var webView: WebView
    private lateinit var webProgressBar: ProgressBar
    private lateinit var setupContainer: ScrollView
    private lateinit var errorContainer: ScrollView
    private lateinit var serverUrlInput: EditText
    private lateinit var scanQrButton: Button
    private lateinit var connectButton: Button
    private lateinit var setupStatusText: TextView
    private lateinit var errorTitleText: TextView
    private lateinit var savedPcInfoChip: TextView
    private lateinit var errorDetailText: TextView
    private lateinit var wakeProgressBar: ProgressBar
    private lateinit var wakePcButton: Button
    private lateinit var retryButton: Button
    private lateinit var errorScanQrButton: Button
    private lateinit var changeServerButton: Button

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val wakeExecutor = Executors.newSingleThreadExecutor()
    private val reconnectExecutor = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }
    private var currentServerUrl: String = ""
    private var wifiNetworkCallback: ConnectivityManager.NetworkCallback? = null

    @Volatile
    private var isWakePolling = false

    @Volatile
    private var isForeground = false

    @Volatile
    private var isAutoReconnecting = false

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            openScannerActivity()
        } else {
            showSetupScreen()
            showSetupStatus("Camera permission denied. Allow Camera in Android Settings or enter your PC address above.", isError = true)
        }
    }

    private val qrScannerLauncher = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents?.trim()
        if (contents.isNullOrEmpty()) {
            showSetupScreen()
            showSetupStatus("QR scan cancelled. Tap Scan QR Code or enter your PC address above.", isError = false)
            return@registerForActivityResult
        }
        val targetUrl = parseDeepLinkOrUrl(contents)
        showSetupScreen()
        if (targetUrl.isNotEmpty()) {
            serverUrlInput.setText(targetUrl)
            verifyAndConnect(targetUrl)
        } else {
            showSetupStatus("That QR code isn't a valid Relay link.", isError = true)
        }
    }

    companion object {
        private const val PREFS_NAME = "pccc_prefs"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_DEVICE_TOKEN = "device_token"
        private const val KEY_WOL_MAC = "wol_mac"
        private const val KEY_WOL_BROADCAST = "wol_broadcast"
        private const val KEY_WOL_LAST_IP = "wol_last_ip"
        private const val KEY_PC_NAME = "wol_pc_name"
        private const val DEFAULT_PORT = 3000
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_main)

        rootContainer = findViewById(R.id.rootContainer)
        webView = findViewById(R.id.remoteWebView)
        webProgressBar = findViewById(R.id.webProgressBar)
        setupContainer = findViewById(R.id.setupContainer)
        errorContainer = findViewById(R.id.errorContainer)
        serverUrlInput = findViewById(R.id.serverUrlInput)
        scanQrButton = findViewById(R.id.scanQrButton)
        connectButton = findViewById(R.id.connectButton)
        setupStatusText = findViewById(R.id.setupStatusText)
        errorTitleText = findViewById(R.id.errorTitleText)
        savedPcInfoChip = findViewById(R.id.savedPcInfoChip)
        errorDetailText = findViewById(R.id.errorDetailText)
        wakeProgressBar = findViewById(R.id.wakeProgressBar)
        wakePcButton = findViewById(R.id.wakePcButton)
        retryButton = findViewById(R.id.retryButton)
        errorScanQrButton = findViewById(R.id.errorScanQrButton)
        changeServerButton = findViewById(R.id.changeServerButton)

        // Apply safe edge-to-edge padding for notches, status bar, and gesture nav bar
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        configureWebView()
        setupBackNavigation()

        scanQrButton.setOnClickListener {
            vibrateDevice(14)
            launchQrScanner()
        }
        errorScanQrButton.setOnClickListener {
            vibrateDevice(14)
            launchQrScanner()
        }
        wakePcButton.setOnClickListener {
            vibrateDevice(24)
            triggerWakeOnLan(fromNativeErrorScreen = true)
        }
        connectButton.setOnClickListener {
            vibrateDevice(14)
            verifyAndConnect(serverUrlInput.text.toString())
        }
        serverUrlInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                verifyAndConnect(serverUrlInput.text.toString())
                true
            } else {
                false
            }
        }

        retryButton.setOnClickListener {
            vibrateDevice(14)
            isWakePolling = false
            wakeProgressBar.visibility = View.GONE
            if (currentServerUrl.isNotEmpty()) {
                loadRemote(currentServerUrl)
            } else {
                showSetupScreen()
            }
        }

        changeServerButton.setOnClickListener {
            vibrateDevice(12)
            showSetupScreen()
        }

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

    private fun showSetupStatus(message: String, isError: Boolean) {
        if (message.isBlank()) {
            setupStatusText.visibility = View.GONE
            setupStatusText.text = ""
            return
        }
        setupStatusText.visibility = View.VISIBLE
        setupStatusText.setTextColor(
            Color.parseColor(if (isError) "#FF6464" else "#A1A1AA")
        )
        setupStatusText.text = message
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
            showSetupStatus("Could not open QR scanner: ${e.localizedMessage ?: "Unknown error"}", isError = true)
        }
    }

    private fun parseDeepLinkOrUrl(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return ""
        return try {
            val uri = Uri.parse(trimmed)
            if (uri.scheme.equals("relay", ignoreCase = true) || uri.scheme.equals("pccc", ignoreCase = true)) {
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
        webView.setBackgroundColor(Color.parseColor("#050608"))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            cacheMode = WebSettings.LOAD_NO_CACHE
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }

        webView.addJavascriptInterface(AndroidBridge(), "AndroidApp")
        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (webView.visibility == View.VISIBLE && newProgress in 1..99) {
                    webProgressBar.visibility = View.VISIBLE
                } else {
                    webProgressBar.visibility = View.GONE
                }
            }
        }
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                webProgressBar.visibility = View.GONE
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
            showSetupStatus("Enter a valid address (e.g. 192.168.1.7:3000 or https://...)", isError = true)
            return
        }

        connectButton.isEnabled = false
        scanQrButton.isEnabled = false
        connectButton.text = "Checking PC…"
        showSetupStatus("Testing connection to ${baseOriginOf(normalized)}…", isError = false)

        ioExecutor.execute {
            val origin = baseOriginOf(normalized)
            val healthUrl = "$origin/api/health"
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
                scanQrButton.isEnabled = true
                connectButton.text = "Connect"
                if (ok) {
                    prefs.edit()
                        .putString(KEY_SERVER_URL, origin)
                        .apply { if (pcName.isNotEmpty()) putString(KEY_PC_NAME, pcName) }
                        .apply()
                    currentServerUrl = origin
                    showSetupStatus(if (pcName.isNotEmpty()) "Connected to $pcName!" else "", isError = false)
                    loadRemote(normalized)
                } else {
                    showSetupStatus("Cannot reach PC ($errMsg). Check your Wi-Fi, Tailscale, or tunnel URL.", isError = true)
                }
            }
        }
    }

    private fun loadRemote(url: String) {
        isWakePolling = false
        isAutoReconnecting = false
        setupContainer.visibility = View.GONE
        errorContainer.visibility = View.GONE
        wakeProgressBar.visibility = View.GONE
        webView.visibility = View.VISIBLE
        webProgressBar.visibility = View.VISIBLE
        webView.loadUrl(url)
    }

    private fun showSetupScreen() {
        isWakePolling = false
        isAutoReconnecting = false
        webProgressBar.visibility = View.GONE
        webView.visibility = View.GONE
        errorContainer.visibility = View.GONE
        setupContainer.visibility = View.VISIBLE
        showSetupStatus("", isError = false)
        serverUrlInput.setText(currentServerUrl)
    }

    private fun showErrorScreen(message: String) {
        webProgressBar.visibility = View.GONE
        webView.visibility = View.GONE
        setupContainer.visibility = View.GONE
        errorContainer.visibility = View.VISIBLE
        wakeProgressBar.visibility = View.GONE

        val savedMac = prefs.getString(KEY_WOL_MAC, "").orEmpty()
        val savedIp = prefs.getString(KEY_WOL_LAST_IP, "").orEmpty()
        val pcName = prefs.getString(KEY_PC_NAME, "").orEmpty()

        if (savedMac.isNotEmpty()) {
            errorTitleText.text = if (pcName.isNotEmpty()) "$pcName is Offline" else "PC is Offline"
            savedPcInfoChip.visibility = View.VISIBLE
            savedPcInfoChip.text = buildString {
                if (savedIp.isNotEmpty()) append("$savedIp  ·  ")
                append(savedMac)
            }
            wakePcButton.visibility = View.VISIBLE
            wakePcButton.isEnabled = true
            wakePcButton.text = "Wake PC"
            errorDetailText.text = "Waiting automatically — Relay will reconnect as soon as your PC turns on, or tap Wake PC."
        } else {
            errorTitleText.text = if (pcName.isNotEmpty()) "Waiting for $pcName…" else "Cannot reach PC"
            savedPcInfoChip.visibility = View.GONE
            wakePcButton.visibility = View.GONE
            errorDetailText.text = "$message\n\nChecking automatically on your Wi-Fi — Relay will reconnect as soon as your PC turns on."
        }
        startAutoReconnectLoop()
    }

    private fun parseMacBytes(mac: String): ByteArray? {
        val hex = mac.replace(Regex("[^a-fA-F0-9]"), "")
        if (hex.length != 12) return null
        if (hex.equals("000000000000", true) || hex.equals("FFFFFFFFFFFF", true)) return null
        return ByteArray(6) { idx ->
            hex.substring(idx * 2, idx * 2 + 2).toInt(16).toByte()
        }
    }

    private fun findActiveWifiNetwork(): Network? {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
            @Suppress("DEPRECATION")
            val networks = cm.allNetworks
            for (net in networks) {
                val caps = cm.getNetworkCapabilities(net) ?: continue
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                    return net
                }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun isOnWifi(): Boolean = findActiveWifiNetwork() != null

    private fun collectWakeTargets(savedBroadcast: String, savedIp: String): Set<String> {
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
            // ignore
        }
        targets.add("255.255.255.255")
        // Unicast fallback to last known LAN IP for routers that drop broadcasts
        if (savedIp.isNotEmpty() && savedIp.matches(Regex("""^(\d{1,3}\.){3}\d{1,3}$"""))) {
            targets.add(savedIp)
        }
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

    private fun isPrivateLanOrigin(origin: String): Boolean {
        return try {
            val host = URL(origin).host
            host.matches(Regex("""^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.).*"""))
        } catch (_: Exception) {
            false
        }
    }

    private fun getLocalWifiIpv4Prefix(): String? {
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        if (ip.matches(Regex("""^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.).*"""))) {
                            val lastDot = ip.lastIndexOf('.')
                            if (lastDot > 0) return ip.substring(0, lastDot)
                        }
                    }
                }
            }
        } catch (_: Exception) {
            // ignore
        }
        return try {
            val host = URL(currentServerUrl).host
            if (host.matches(Regex("""^(\d{1,3}\.){3}\d{1,3}$"""))) {
                host.substring(0, host.lastIndexOf('.'))
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun discoverRelayServerOnLan(preferredPcName: String): String? {
        val prefix = getLocalWifiIpv4Prefix() ?: return null
        val port = try {
            val p = URL(currentServerUrl).port
            if (p > 0) p else DEFAULT_PORT
        } catch (_: Exception) {
            DEFAULT_PORT
        }

        val pool = Executors.newFixedThreadPool(24)
        val exactMatch = AtomicReference<String?>(null)
        val firstMatch = AtomicReference<String?>(null)
        val latch = CountDownLatch(254)

        for (octet in 1..254) {
            pool.execute {
                try {
                    if (exactMatch.get() != null || !isForeground || errorContainer.visibility != View.VISIBLE) {
                        return@execute
                    }
                    val candidateOrigin = "http://$prefix.$octet:$port"
                    val conn = (URL("$candidateOrigin/api/health").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 350
                        readTimeout = 450
                        instanceFollowRedirects = false
                        requestMethod = "GET"
                    }
                    try {
                        if (conn.responseCode in 200..299) {
                            val body = conn.inputStream.bufferedReader().use { it.readText() }
                            val json = JSONObject(body)
                            if (json.optBoolean("ok", false) && json.optString("app") == "pc-command-center") {
                                val foundName = json.optString("pcName", "")
                                firstMatch.compareAndSet(null, candidateOrigin)
                                if (preferredPcName.isNotEmpty() && foundName.equals(preferredPcName, ignoreCase = true)) {
                                    exactMatch.compareAndSet(null, candidateOrigin)
                                }
                            }
                        }
                    } finally {
                        conn.disconnect()
                    }
                } catch (_: Exception) {
                    // host unreachable
                } finally {
                    latch.countDown()
                }
            }
        }

        try {
            latch.await(3500, TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            // interrupted
        } finally {
            pool.shutdownNow()
        }
        return exactMatch.get() ?: firstMatch.get()
    }

    private fun startAutoReconnectLoop() {
        if (!isForeground || isAutoReconnecting || isFinishing || isDestroyed) return
        if (currentServerUrl.isEmpty()) return
        isAutoReconnecting = true

        reconnectExecutor.execute {
            var attempt = 0
            try {
                while (isAutoReconnecting && isForeground && !isFinishing && !isDestroyed) {
                    if (errorContainer.visibility != View.VISIBLE) break
                    val origin = currentServerUrl
                    if (origin.isEmpty()) break

                    if (!isWakePolling) {
                        if (checkServerHealthy(origin)) {
                            runOnUiThread {
                                if (errorContainer.visibility == View.VISIBLE && !isWakePolling) {
                                    loadRemote(origin)
                                }
                            }
                            break
                        }

                        // Periodically scan local /24 subnet in case PC received a new Wi-Fi IP after reboot
                        if (attempt % 3 == 2 && isOnWifi() && isPrivateLanOrigin(origin)) {
                            val savedPcName = prefs.getString(KEY_PC_NAME, "").orEmpty()
                            val discovered = discoverRelayServerOnLan(savedPcName)
                            if (!discovered.isNullOrEmpty()) {
                                if (discovered != origin) {
                                    prefs.edit().putString(KEY_SERVER_URL, discovered).commit()
                                    currentServerUrl = discovered
                                }
                                runOnUiThread {
                                    serverUrlInput.setText(discovered)
                                    if (errorContainer.visibility == View.VISIBLE && !isWakePolling) {
                                        loadRemote(discovered)
                                    }
                                }
                                break
                            }
                        }
                    }

                    attempt += 1
                    try {
                        Thread.sleep(2500)
                    } catch (_: InterruptedException) {
                        break
                    }
                }
            } finally {
                isAutoReconnecting = false
            }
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

        if (!isOnWifi()) {
            val msg = "Turn on Wi-Fi on the same network as your PC to send Wake-on-LAN."
            if (fromNativeErrorScreen) {
                errorDetailText.text = msg
            } else {
                notifyWebWakeResult(false, msg)
            }
            return
        }

        val savedBroadcast = prefs.getString(KEY_WOL_BROADCAST, "255.255.255.255").orEmpty()
        val savedLastIp = prefs.getString(KEY_WOL_LAST_IP, "").orEmpty()

        if (fromNativeErrorScreen) {
            wakePcButton.isEnabled = false
            wakePcButton.text = "Sending Wake Signal…"
            wakeProgressBar.visibility = View.VISIBLE
            errorDetailText.text = "Broadcasting Wake-on-LAN packets to $savedMac…"
        }

        isWakePolling = true
        wakeExecutor.execute {
            val magicPacket = ByteArray(6 + 16 * 6)
            for (i in 0 until 6) magicPacket[i] = 0xFF.toByte()
            for (i in 1..16) {
                System.arraycopy(macBytes, 0, magicPacket, i * 6, 6)
            }

            val targets = collectWakeTargets(savedBroadcast, savedLastIp)
            val ports = intArrayOf(9, 7)
            var sentCount = 0

            val wifiManager = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val multicastLock = try {
                wifiManager?.createMulticastLock("pccc_wol_lock")?.apply {
                    setReferenceCounted(false)
                    acquire()
                }
            } catch (_: Exception) {
                null
            }

            val wifiNetwork = findActiveWifiNetwork()

            try {
                DatagramSocket().use { socket ->
                    socket.broadcast = true
                    try {
                        wifiNetwork?.bindSocket(socket)
                    } catch (_: Exception) {
                        // Continue with default routing if bind fails
                    }
                    repeat(5) { attempt ->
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
                                    // Try remaining targets
                                }
                            }
                        }
                        if (attempt < 4) Thread.sleep(160)
                    }
                }
            } catch (e: Exception) {
                try {
                    multicastLock?.release()
                } catch (_: Exception) {
                }
                isWakePolling = false
                val err = "Wake failed (${e.localizedMessage ?: "Wi-Fi broadcast blocked"})."
                runOnUiThread {
                    wakeProgressBar.visibility = View.GONE
                    if (fromNativeErrorScreen) {
                        wakePcButton.isEnabled = true
                        wakePcButton.text = "Wake PC"
                        errorDetailText.text = err
                    } else {
                        notifyWebWakeResult(false, err)
                    }
                }
                return@execute
            } finally {
                try {
                    if (multicastLock?.isHeld == true) multicastLock.release()
                } catch (_: Exception) {
                }
            }

            if (sentCount == 0) {
                isWakePolling = false
                val err = "Could not send wake packets. Make sure your phone is on the same Wi-Fi."
                runOnUiThread {
                    wakeProgressBar.visibility = View.GONE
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
                    errorDetailText.text = "Sent $sentCount wake packets to $savedMac. Waiting for your PC to wake up…"
                } else {
                    notifyWebWakeResult(true, "Sent wake packets to $savedMac over Wi-Fi!")
                }
            }

            // Poll /api/health every 2s for up to 36s when waking from offline screen
            if (fromNativeErrorScreen && currentServerUrl.isNotEmpty()) {
                var woke = false
                for (attempt in 1..18) {
                    if (!isWakePolling) break
                    try {
                        Thread.sleep(2000)
                    } catch (_: InterruptedException) {
                        break
                    }
                    if (!isWakePolling) break
                    runOnUiThread {
                        if (errorContainer.visibility == View.VISIBLE && isWakePolling) {
                            errorDetailText.text = "Waiting for PC to wake up… ($attempt/18)"
                        }
                    }
                    if (checkServerHealthy(currentServerUrl)) {
                        woke = true
                        break
                    }
                }
                isWakePolling = false
                runOnUiThread {
                    wakeProgressBar.visibility = View.GONE
                    if (woke) {
                        loadRemote(currentServerUrl)
                    } else if (errorContainer.visibility == View.VISIBLE) {
                        wakePcButton.isEnabled = true
                        wakePcButton.text = "Wake PC"
                        errorDetailText.text = "No reply yet. If your PC uses Wi-Fi, many PCs only support Wake-on-LAN over Ethernet cable—or enable Wake on LAN in BIOS and run the PowerShell WoL command in /admin → Settings."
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
            saveWolDetails(mac, broadcast, "", "")
        }

        @JavascriptInterface
        fun saveWolDetails(mac: String, broadcast: String, lastIp: String, pcName: String) {
            if (parseMacBytes(mac) == null) return
            val cleanMac = mac.trim().uppercase()
            val cleanBroadcast = if (broadcast.isNotBlank()) broadcast.trim() else "255.255.255.255"
            prefs.edit()
                .putString(KEY_WOL_MAC, cleanMac)
                .putString(KEY_WOL_BROADCAST, cleanBroadcast)
                .putString(KEY_WOL_LAST_IP, lastIp.trim())
                .apply {
                    if (pcName.isNotBlank()) putString(KEY_PC_NAME, pcName.trim())
                }
                .apply()
        }

        @JavascriptInterface
        fun clearWolInfo() {
            prefs.edit()
                .remove(KEY_WOL_MAC)
                .remove(KEY_WOL_BROADCAST)
                .remove(KEY_WOL_LAST_IP)
                .apply()
        }

        @JavascriptInterface
        fun hasWolInfo(): Boolean = !prefs.getString(KEY_WOL_MAC, "").isNullOrEmpty()

        @JavascriptInterface
        fun wakePc() {
            runOnUiThread { triggerWakeOnLan(fromNativeErrorScreen = false) }
        }

        @JavascriptInterface
        fun hasBiometricSupport(): Boolean {
            return try {
                val bm = BiometricManager.from(this@MainActivity)
                val authenticators = BiometricManager.Authenticators.BIOMETRIC_WEAK or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL
                bm.canAuthenticate(authenticators) == BiometricManager.BIOMETRIC_SUCCESS
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun authenticateUnlock() {
            runOnUiThread { showUnlockBiometricPrompt() }
        }

        @JavascriptInterface
        fun saveAuthToken(token: String) {
            val clean = token.trim()
            if (clean.isEmpty()) return
            prefs.edit().putString(KEY_DEVICE_TOKEN, clean).commit()
        }

        @JavascriptInterface
        fun getAuthToken(): String = prefs.getString(KEY_DEVICE_TOKEN, "") ?: ""

        @JavascriptInterface
        fun clearAuthToken() {
            prefs.edit().remove(KEY_DEVICE_TOKEN).commit()
        }

        @JavascriptInterface
        fun getVersion(): String = "2.5.0"
    }

    private fun notifyWebUnlockAuth(ok: Boolean, message: String) {
        val safeMsg = JSONObject.quote(message)
        runOnUiThread {
            if (webView.visibility == View.VISIBLE) {
                webView.evaluateJavascript(
                    "if (window.__relayOnUnlockAuth) window.__relayOnUnlockAuth($ok, $safeMsg);",
                    null
                )
            }
        }
    }

    private fun showUnlockBiometricPrompt() {
        val authenticators = BiometricManager.Authenticators.BIOMETRIC_WEAK or
            BiometricManager.Authenticators.DEVICE_CREDENTIAL
        val canAuth = try {
            BiometricManager.from(this).canAuthenticate(authenticators)
        } catch (_: Exception) {
            BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED
        }

        if (canAuth != BiometricManager.BIOMETRIC_SUCCESS) {
            // Device has no lock screen/biometrics configured — allow unlocking cleanly
            notifyWebUnlockAuth(true, "")
            return
        }

        val executor = ContextCompat.getMainExecutor(this)
        val prompt = BiometricPrompt(
            this,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    super.onAuthenticationSucceeded(result)
                    vibrateDevice(22)
                    notifyWebUnlockAuth(true, "")
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    super.onAuthenticationError(errorCode, errString)
                    val cancelled = errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                        errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                        errorCode == BiometricPrompt.ERROR_CANCELED
                    notifyWebUnlockAuth(false, if (cancelled) "Unlock cancelled" else errString.toString())
                }

                override fun onAuthenticationFailed() {
                    super.onAuthenticationFailed()
                    vibrateDevice(30)
                }
            }
        )

        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock PC")
            .setSubtitle("Verify with your fingerprint or phone PIN")
            .setAllowedAuthenticators(authenticators)
            .build()

        prompt.authenticate(info)
    }

    override fun onResume() {
        super.onResume()
        isForeground = true
        registerWifiReconnectCallback()
        if (errorContainer.visibility == View.VISIBLE) {
            startAutoReconnectLoop()
        }
    }

    override fun onPause() {
        isForeground = false
        isAutoReconnecting = false
        unregisterWifiReconnectCallback()
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
            // ignore
        }
        super.onPause()
    }

    private fun registerWifiReconnectCallback() {
        if (wifiNetworkCallback != null) return
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val req = NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .build()
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    runOnUiThread {
                        if (!isForeground) return@runOnUiThread
                        if (errorContainer.visibility == View.VISIBLE) {
                            startAutoReconnectLoop()
                        } else if (webView.visibility == View.VISIBLE) {
                            webView.evaluateJavascript("window.dispatchEvent(new Event('online'));", null)
                        }
                    }
                }
            }
            cm.registerNetworkCallback(req, cb)
            wifiNetworkCallback = cb
        } catch (_: Exception) {
            // ignore if connectivity permission restricted
        }
    }

    private fun unregisterWifiReconnectCallback() {
        val cb = wifiNetworkCallback ?: return
        wifiNetworkCallback = null
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            cm?.unregisterNetworkCallback(cb)
        } catch (_: Exception) {
            // ignore
        }
    }

    override fun onDestroy() {
        isForeground = false
        isAutoReconnecting = false
        isWakePolling = false
        unregisterWifiReconnectCallback()
        ioExecutor.shutdownNow()
        wakeExecutor.shutdownNow()
        reconnectExecutor.shutdownNow()
        webView.destroy()
        super.onDestroy()
    }
}
