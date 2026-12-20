package com.antigravity.ide

import android.annotation.SuppressLint
import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.speech.RecognizerIntent
import android.view.KeyEvent
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var rootLayout: FrameLayout
    private lateinit var termuxLauncher: TermuxBridgeLauncher
    private val prefs by lazy { getSharedPreferences("agy_ide_prefs", Context.MODE_PRIVATE) }
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingDeepLinkPrompt: String = ""
    @Volatile private var isAppForeground: Boolean = true

    private val filePickerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val cb = filePathCallback
            filePathCallback = null
            if (cb == null) return@registerForActivityResult
            if (result.resultCode == Activity.RESULT_OK && result.data != null) {
                val clip = result.data?.clipData
                val uris = if (clip != null) {
                    Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                } else {
                    result.data?.data?.let { arrayOf(it) }
                }
                cb.onReceiveValue(uris)
            } else {
                cb.onReceiveValue(null)
            }
        }

    private val voiceLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == Activity.RESULT_OK) {
                val matches = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                val spoken = matches?.firstOrNull().orEmpty()
                if (spoken.isNotBlank()) {
                    val escaped = spoken.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")
                    runOnUiThread {
                        webView.evaluateJavascript("window.__agyOnVoiceResult && window.__agyOnVoiceResult('$escaped')", null)
                    }
                }
            }
        }

    private val notifPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            runOnUiThread {
                if (::webView.isInitialized) {
                    webView.evaluateJavascript("window.__agyOnNotificationPermission && window.__agyOnNotificationPermission($granted)", null)
                }
            }
        }

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                val port = prefs.getInt("bridge_port", 4490)
                val token = prefs.getString("bridge_token", "") ?: ""
                val result = termuxLauncher.startBridge(port, token)
                notifyWebTermuxResult("perm_granted:$result")
            } else {
                notifyWebTermuxResult("perm_denied")
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.parseColor("#111114")
        window.navigationBarColor = Color.parseColor("#111114")

        termuxLauncher = TermuxBridgeLauncher(this)
        ensureNotificationChannel()
        captureDeepLink(intent)

        val assetLoader = WebViewAssetLoader.Builder()
            .setHttpAllowed(true)
            .setDomain("localhost")
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#111114"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.setSupportZoom(false)

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?,
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback
                    return try {
                        val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            type = "image/*"
                            addCategory(Intent.CATEGORY_OPENABLE)
                        }
                        filePickerLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        this@MainActivity.filePathCallback = null
                        false
                    }
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val uri = request.url
                    return if (uri.host == "localhost" && (uri.port == -1 || uri.port == 80)) {
                        assetLoader.shouldInterceptRequest(uri)
                    } else {
                        null
                    }
                }
            }
            addJavascriptInterface(JsBridge(), "AndroidBridge")
        }

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#111114"))
            addView(
                webView,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars()
                    or WindowInsetsCompat.Type.displayCutout()
                    or WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            WindowInsetsCompat.CONSUMED
        }
        WindowCompat.getInsetsController(window, rootLayout).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        setContentView(rootLayout)
        webView.loadUrl("http://localhost/assets/www/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("window.__agyHandleBack ? window.__agyHandleBack() : false") { value ->
                    if (value != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })

        if (termuxLauncher.isTermuxInstalled() && !termuxLauncher.hasRunCommandPermission()) {
            permissionLauncher.launch(TermuxBridgeLauncher.PERMISSION_RUN_COMMAND)
        } else if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            !prefs.getBoolean("notif_perm_requested", false)
        ) {
            prefs.edit().putBoolean("notif_perm_requested", true).apply()
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    override fun onResume() {
        super.onResume()
        isAppForeground = true
        if (::webView.isInitialized) {
            webView.evaluateJavascript("window.__agyOnVisibilityChange && window.__agyOnVisibilityChange(true)", null)
            webView.evaluateJavascript("window.__agyOnTermuxResult && window.__agyOnTermuxResult('resume')", null)
        }
    }

    override fun onPause() {
        isAppForeground = false
        if (::webView.isInitialized) {
            webView.evaluateJavascript("window.__agyOnVisibilityChange && window.__agyOnVisibilityChange(false)", null)
        }
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        captureDeepLink(intent)
        if (pendingDeepLinkPrompt.isNotBlank() && ::webView.isInitialized) {
            val safe = pendingDeepLinkPrompt.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n")
            webView.evaluateJavascript("window.__agyOnDeepLinkPrompt && window.__agyOnDeepLinkPrompt('$safe')", null)
        }
        if (intent.action == "com.antigravity.ide.TERMUX_RESULT") {
            val bundle = intent.getBundleExtra("result")
            val exitCode = bundle?.getInt("exitCode", -1) ?: -1
            val stderr = bundle?.getString("stderr")?.trim().orEmpty()
            val summary = if (exitCode == 0) "exit=0" else "exit=$exitCode $stderr".trim()
            notifyWebTermuxResult(summary)
        }
    }

    private fun captureDeepLink(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "antigravity" && data.host == "open") {
            val prompt = data.getQueryParameter("prompt").orEmpty().trim()
            if (prompt.isNotBlank()) {
                pendingDeepLinkPrompt = prompt
            }
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(NotificationManager::class.java)
            if (mgr.getNotificationChannel("antigravity_tasks") == null) {
                val ch = NotificationChannel(
                    "antigravity_tasks",
                    "Task Completions",
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "Notifications when Antigravity agent tasks complete or fail."
                }
                mgr.createNotificationChannel(ch)
            }
            if (mgr.getNotificationChannel("antigravity_permissions") == null) {
                val ch = NotificationChannel(
                    "antigravity_permissions",
                    "Permission Requests",
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "Alerts when the agent needs approval to run a tool or command."
                }
                mgr.createNotificationChannel(ch)
            }
            if (mgr.getNotificationChannel("antigravity_automations") == null) {
                val ch = NotificationChannel(
                    "antigravity_automations",
                    "Automations",
                    NotificationManager.IMPORTANCE_DEFAULT,
                ).apply {
                    description = "Notifications when scheduled Antigravity automations complete."
                }
                mgr.createNotificationChannel(ch)
            }
        }
    }

    private fun createOpenAppIntent(reqCode: Int): PendingIntent {
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            this,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            val combo = keyEventToCombo(event)
            if (combo != null) {
                val escaped = combo.replace("\\", "\\\\").replace("'", "\\'")
                webView.evaluateJavascript("window.__agyDispatchShortcut && window.__agyDispatchShortcut('$escaped')", null)
                if (combo != "Esc") return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun keyEventToCombo(event: KeyEvent): String? {
        if (event.keyCode == KeyEvent.KEYCODE_ESCAPE) return "Esc"
        if (!event.isCtrlPressed && !event.isMetaPressed) return null
        val shift = event.isShiftPressed
        return when (event.keyCode) {
            KeyEvent.KEYCODE_P -> if (shift) "Ctrl+Shift+P" else "Ctrl+P"
            KeyEvent.KEYCODE_K -> if (shift) "Ctrl+Shift+K" else "Ctrl+K"
            KeyEvent.KEYCODE_M -> if (!shift) "Ctrl+M" else null
            KeyEvent.KEYCODE_J -> if (!shift) "Ctrl+J" else null
            KeyEvent.KEYCODE_F -> if (shift) "Ctrl+Shift+F" else null
            KeyEvent.KEYCODE_O -> if (shift) "Ctrl+Shift+O" else null
            KeyEvent.KEYCODE_G -> if (!shift) "Ctrl+G" else null
            KeyEvent.KEYCODE_E -> if (!shift) "Ctrl+E" else null
            KeyEvent.KEYCODE_L -> if (!shift) "Ctrl+L" else null
            KeyEvent.KEYCODE_I -> if (!shift) "Ctrl+I" else null
            KeyEvent.KEYCODE_N -> if (!shift) "Ctrl+N" else null
            KeyEvent.KEYCODE_B -> if (!shift) "Ctrl+B" else null
            KeyEvent.KEYCODE_GRAVE -> if (!shift) "Ctrl+`" else null
            KeyEvent.KEYCODE_S -> if (!shift) "Ctrl+S" else null
            KeyEvent.KEYCODE_W -> if (!shift) "Ctrl+W" else null
            KeyEvent.KEYCODE_COMMA -> if (!shift) "Ctrl+," else null
            else -> null
        }
    }

    private fun notifyWebTermuxResult(message: String) {
        val safe = message.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")
        runOnUiThread {
            webView.evaluateJavascript("window.__agyOnTermuxResult && window.__agyOnTermuxResult('$safe')", null)
        }
    }

    inner class JsBridge {
        @JavascriptInterface
        fun isAndroidApp(): Boolean = true

        @JavascriptInterface
        fun getBridgePort(): Int = prefs.getInt("bridge_port", 4490)

        @JavascriptInterface
        fun getBridgeToken(): String = prefs.getString("bridge_token", "") ?: ""

        @JavascriptInterface
        fun setBridgeConfig(port: Int, token: String) {
            prefs.edit()
                .putInt("bridge_port", port)
                .putString("bridge_token", token)
                .apply()
        }

        @JavascriptInterface
        fun startTermuxBridge(port: Int, token: String): String = termuxLauncher.startBridge(port, token)

        @JavascriptInterface
        fun wakeTermuxAndStart(port: Int, token: String): String = termuxLauncher.wakeTermuxAndStart(port, token)

        @JavascriptInterface
        fun installTermuxBridge(port: Int, token: String): String = termuxLauncher.installBridge(port, token)

        @JavascriptInterface
        fun openTermux() {
            runOnUiThread { termuxLauncher.openTermux() }
        }

        @JavascriptInterface
        fun hasTermuxPermission(): Boolean = termuxLauncher.hasRunCommandPermission()

        @JavascriptInterface
        fun requestTermuxPermission() {
            runOnUiThread {
                permissionLauncher.launch(TermuxBridgeLauncher.PERMISSION_RUN_COMMAND)
            }
        }

        @JavascriptInterface
        fun startVoiceInput(): Boolean {
            return try {
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak your prompt...")
                }
                runOnUiThread { voiceLauncher.launch(intent) }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun consumeDeepLinkPrompt(): String {
            val p = pendingDeepLinkPrompt
            pendingDeepLinkPrompt = ""
            return p
        }

        @JavascriptInterface
        fun isAppForeground(): Boolean = isAppForeground

        @JavascriptInterface
        fun hasNotificationPermission(): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
            return ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        }

        @JavascriptInterface
        fun requestNotificationPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                runOnUiThread {
                    notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
        }

        @JavascriptInterface
        fun showNotification(title: String, body: String) {
            showTaskNotification("antigravity_automations", title, body, "")
        }

        @JavascriptInterface
        fun showTaskNotification(channel: String, title: String, body: String, tag: String) {
            if (!hasNotificationPermission()) return
            val targetChannel = when (channel) {
                "antigravity_tasks", "antigravity_permissions", "antigravity_automations" -> channel
                else -> "antigravity_tasks"
            }
            val notifId = if (tag.isNotBlank()) tag.hashCode() else (System.currentTimeMillis() and 0x7fffffff).toInt()
            val builder = NotificationCompat.Builder(this@MainActivity, targetChannel)
                .setSmallIcon(R.drawable.ic_launcher)
                .setContentTitle(title.ifBlank { "Antigravity IDE" })
                .setContentText(body.take(160))
                .setStyle(NotificationCompat.BigTextStyle().bigText(body.take(500)))
                .setContentIntent(createOpenAppIntent(notifId))
                .setAutoCancel(true)
            if (targetChannel == "antigravity_tasks" || targetChannel == "antigravity_permissions") {
                builder.priority = NotificationCompat.PRIORITY_HIGH
            }
            NotificationManagerCompat.from(this@MainActivity).notify(notifId, builder.build())
        }

        @JavascriptInterface
        fun showPermissionNotification(
            requestId: String,
            title: String,
            body: String,
            allowOptionId: String,
            denyOptionId: String,
        ) {
            if (!hasNotificationPermission()) return
            val notifId = "perm_$requestId".hashCode()
            val allowId = allowOptionId.ifBlank { "allow_once" }
            val denyId = denyOptionId.ifBlank { "reject_once" }

            val allowIntent = Intent(this@MainActivity, NotificationActionReceiver::class.java).apply {
                action = NotificationActionReceiver.ACTION_PERMISSION_REPLY
                putExtra(NotificationActionReceiver.EXTRA_REQUEST_ID, requestId)
                putExtra(NotificationActionReceiver.EXTRA_OPTION_ID, allowId)
                putExtra(NotificationActionReceiver.EXTRA_NOTIF_ID, notifId)
            }
            val denyIntent = Intent(this@MainActivity, NotificationActionReceiver::class.java).apply {
                action = NotificationActionReceiver.ACTION_PERMISSION_REPLY
                putExtra(NotificationActionReceiver.EXTRA_REQUEST_ID, requestId)
                putExtra(NotificationActionReceiver.EXTRA_OPTION_ID, denyId)
                putExtra(NotificationActionReceiver.EXTRA_NOTIF_ID, notifId)
            }
            val allowPending = PendingIntent.getBroadcast(
                this@MainActivity,
                notifId * 3 + 1,
                allowIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val denyPending = PendingIntent.getBroadcast(
                this@MainActivity,
                notifId * 3 + 2,
                denyIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

            val n = NotificationCompat.Builder(this@MainActivity, "antigravity_permissions")
                .setSmallIcon(R.drawable.ic_launcher)
                .setContentTitle(title.ifBlank { "Permission Required" })
                .setContentText(body.take(160))
                .setStyle(NotificationCompat.BigTextStyle().bigText(body.take(500)))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(createOpenAppIntent(notifId))
                .addAction(0, "Allow", allowPending)
                .addAction(0, "Deny", denyPending)
                .setAutoCancel(true)
                .build()
            NotificationManagerCompat.from(this@MainActivity).notify(notifId, n)
        }

        @JavascriptInterface
        fun cancelNotification(tag: String) {
            if (tag.isNotBlank()) {
                NotificationManagerCompat.from(this@MainActivity).cancel(tag.hashCode())
            }
        }

        @JavascriptInterface
        fun setSystemBarTheme(hexColor: String, isLight: Boolean) {
            runOnUiThread {
                try {
                    val color = Color.parseColor(hexColor)
                    window.statusBarColor = color
                    window.navigationBarColor = color
                    if (::rootLayout.isInitialized) {
                        rootLayout.setBackgroundColor(color)
                        WindowCompat.getInsetsController(window, rootLayout).apply {
                            isAppearanceLightStatusBars = isLight
                            isAppearanceLightNavigationBars = isLight
                        }
                    }
                    if (::webView.isInitialized) {
                        webView.setBackgroundColor(color)
                    }
                } catch (_: Exception) {}
            }
        }
    }
}
