package com.salarycalc.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import com.salarycalc.app.bridge.SalaryJsBridge
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.location.ClockOutPromptEvent
import com.salarycalc.app.location.GeofenceBroadcastReceiver
import com.salarycalc.app.location.LocationNotificationHelper
import com.salarycalc.app.location.LocationConfigStore
import com.salarycalc.app.location.WorkplaceGeofenceManager
import com.salarycalc.app.widget.SlimBarWidgetProvider
import org.json.JSONObject

/**
 * 하이브리드 자동 최신화 WebView 컨테이너 Activity
 * - 온라인: GitHub Pages PWA 최신 버전 로드 (UI/기능 수정 시 APK 재설치 불필요)
 * - 오프라인/로드 실패: APK 내장 assets/web 정적 번들로 자동 fallback
 * - Android 15 Edge-to-Edge WindowInsets(상태바/펀치홀/네비바/키보드) 자동 안전 여백 적용
 * - 한 줄 홈 화면 위젯 + 위치 기반 출퇴근(Geofencing) 양방향 실시간 동기화
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var repository: SalaryRepository
    private lateinit var locationStore: LocationConfigStore
    private var loadedFallback = false
    private var pageReady = false
    private var lastFallbackBackAt: Long? = null
    private var pendingClockOutIntent: Intent? = null
    private var isForeground = false
    private var promptInFlight = false
    private var webPageGeneration = 0
    private var lastPushedStateUpdatedAt = -1L
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileChooserCallback
        fileChooserCallback = null
        if (callback == null) return@registerForActivityResult
        val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    private val foregroundPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        SlimBarWidgetProvider.refreshAllWidgets(this)
        if (locationStore.hasFineLocationPermission() &&
            !locationStore.hasBackgroundLocationPermission() &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
        ) {
            backgroundPermissionLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        } else {
            WorkplaceGeofenceManager.syncGeofence(this) { _, msg ->
                pushLocationStatusToWebView(locationStore.exportStatusJson(msg))
            }
        }
    }

    private val backgroundPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        WorkplaceGeofenceManager.syncGeofence(this) { _, msg ->
            pushLocationStatusToWebView(locationStore.exportStatusJson(msg))
        }
    }

    private val widgetStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == SlimBarWidgetProvider.ACTION_STATE_CHANGED) {
                pushNativeStateToWebView(force = true)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pendingClockOutIntent = intent?.takeIf {
            it.hasExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS)
        }

        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        repository = SalaryRepository(this)
        locationStore = LocationConfigStore(this)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                cacheMode = WebSettings.LOAD_DEFAULT
                allowFileAccess = false
                allowContentAccess = true
                useWideViewPort = true
                loadWithOverviewMode = true
            }

            addJavascriptInterface(
                SalaryJsBridge(
                    context = this@MainActivity,
                    repository = repository,
                    onShareIntent = { shareIntent ->
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                try {
                                    startActivity(shareIntent)
                                } catch (_: Exception) {
                                    // ignore missing share target
                                }
                            }
                        }
                    },
                    onRequestLocationPermissions = {
                        runOnUiThread { requestLocationPermissionFlow() }
                    },
                    onCaptureWorkplaceLocation = {
                        runOnUiThread { captureWorkplaceLocationFlow() }
                    },
                    onPushLocationStatus = { statusJson ->
                        pushLocationStatusToWebView(statusJson)
                    }
                ),
                SalaryJsBridge.JS_BRIDGE_NAME
            )

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    val allowedHost = Uri.parse(BuildConfig.WEBAPP_URL).host
                    if (uri.host == LOCAL_ASSET_HOST || (allowedHost != null && uri.host == allowedHost)) {
                        return false
                    }
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                        // ignore
                    }
                    return true
                }

                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    if (request.url.host == LOCAL_ASSET_HOST) {
                        return assetLoader.shouldInterceptRequest(request.url)
                    }
                    return null
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    pageReady = false
                    promptInFlight = false
                    webPageGeneration++
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pageReady = true
                    pushNativeStateToWebView(force = true)
                    pushLocationStatusToWebView(locationStore.exportStatusJson())
                    showPendingClockOutPrompt()
                }

                override fun onReceivedError(
                    view: WebView,
                    request: WebResourceRequest,
                    error: WebResourceError
                ) {
                    super.onReceivedError(view, request, error)
                    if (request.isForMainFrame && !loadedFallback) {
                        loadOfflineFallback()
                    }
                }

                override fun onReceivedHttpError(
                    view: WebView,
                    request: WebResourceRequest,
                    errorResponse: WebResourceResponse
                ) {
                    super.onReceivedHttpError(view, request, errorResponse)
                    if (request.isForMainFrame && errorResponse.statusCode >= 400 && !loadedFallback) {
                        loadOfflineFallback()
                    }
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = filePathCallback
                    return try {
                        val intent = fileChooserParams?.createIntent()
                            ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = "*/*"
                            }
                        fileChooserLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        fileChooserCallback = null
                        false
                    }
                }
            }
        }

        val rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
            addView(webView)
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { v, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val bottomPadding = maxOf(bars.bottom, ime.bottom)
            v.setPadding(bars.left, bars.top, bars.right, bottomPadding)
            WindowInsetsCompat.CONSUMED
        }

        setContentView(rootContainer)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "typeof window.salaryHandleBack === 'function' ? window.salaryHandleBack() : 'unavailable'"
                ) { result ->
                    if (isFinishing || isDestroyed) return@evaluateJavascript
                    when (result) {
                        "\"exit\"" -> finish()
                        "\"handled\"" -> lastFallbackBackAt = null
                        else -> handleLegacyWebBack()
                    }
                }
            }
        })

        val filter = IntentFilter(SlimBarWidgetProvider.ACTION_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(widgetStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(widgetStateReceiver, filter)
        }

        // 고정판(FIXED_BUNDLE)은 GitHub Pages를 타지 않고 APK에 넣은 화면만 연다.
        if (BuildConfig.FORCE_BUNDLED_WEB || !isNetworkAvailable()) {
            loadOfflineFallback()
        } else {
            webView.loadUrl(BuildConfig.WEBAPP_URL)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.hasExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS)) {
            pendingClockOutIntent = intent
            if (pageReady) {
                pushNativeStateToWebView(force = true)
                showPendingClockOutPrompt()
            }
        }
    }

    // A cached page from an older APK may not expose the shared back handler yet.
    private fun handleLegacyWebBack() {
        val now = SystemClock.elapsedRealtime()
        if (lastFallbackBackAt?.let { now - it <= 2_000L } == true) {
            finish()
            return
        }
        lastFallbackBackAt = now
        Toast.makeText(this, R.string.back_press_again_to_exit, Toast.LENGTH_SHORT).show()
    }

    override fun onResume() {
        super.onResume()
        isForeground = true
        webView.onResume()
        SlimBarWidgetProvider.refreshAllWidgets(this)
        if (pageReady) {
            pushNativeStateToWebView(force = false)
            pushLocationStatusToWebView(locationStore.exportStatusJson())
            showPendingClockOutPrompt()
        }
    }

    override fun onPause() {
        isForeground = false
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = null
        try {
            unregisterReceiver(widgetStateReceiver)
        } catch (_: Exception) {
            // already unregistered
        }
        webView.removeJavascriptInterface(SalaryJsBridge.JS_BRIDGE_NAME)
        (webView.parent as? android.view.ViewGroup)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    private fun requestLocationPermissionFlow() {
        val needed = mutableListOf<String>()
        if (!locationStore.hasFineLocationPermission()) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION)
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !locationStore.hasNotificationPermission()
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }

        if (needed.isNotEmpty()) {
            foregroundPermissionLauncher.launch(needed.toTypedArray())
        } else if (!locationStore.hasBackgroundLocationPermission() &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
        ) {
            backgroundPermissionLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        } else {
            WorkplaceGeofenceManager.syncGeofence(this) { _, msg ->
                pushLocationStatusToWebView(locationStore.exportStatusJson(msg))
            }
        }
    }

    private fun captureWorkplaceLocationFlow() {
        if (!locationStore.hasFineLocationPermission()) {
            requestLocationPermissionFlow()
            return
        }
        WorkplaceGeofenceManager.captureCurrentLocation(this) { ok, lat, lng, msg ->
            if (ok) {
                val updated = locationStore.load().copy(latitude = lat, longitude = lng)
                locationStore.save(updated)
                if (updated.enabled) {
                    WorkplaceGeofenceManager.syncGeofence(this) { _, geoMsg ->
                        pushLocationStatusToWebView(locationStore.exportStatusJson("$msg ($geoMsg)"))
                    }
                } else {
                    pushLocationStatusToWebView(locationStore.exportStatusJson(msg))
                }
            } else {
                pushLocationStatusToWebView(locationStore.exportStatusJson(msg))
            }
        }
    }

    private fun loadOfflineFallback() {
        loadedFallback = true
        webView.loadUrl(LOCAL_BUNDLE_URL)
    }

    private fun pushNativeStateToWebView(force: Boolean = false) {
        if (isDestroyed || isFinishing) return
        val currentUpdatedAt = repository.loadUpdatedAtMillis()
        if (!force && currentUpdatedAt <= lastPushedStateUpdatedAt) return
        lastPushedStateUpdatedAt = currentUpdatedAt
        val stateJson = repository.exportFullStateJson()
        val quoted = JSONObject.quote(stateJson)
        val script = "window.__onNativeStateUpdated && window.__onNativeStateUpdated($quoted);"
        webView.post {
            if (!isDestroyed && !isFinishing) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun pushLocationStatusToWebView(statusJson: String) {
        if (isDestroyed || isFinishing) return
        val quoted = JSONObject.quote(statusJson)
        val script = "window.__onLocationStatusUpdated && window.__onLocationStatusUpdated($quoted);"
        webView.post {
            if (!isDestroyed && !isFinishing) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun showPendingClockOutPrompt(attempt: Int = 0) {
        if (!pageReady || !isForeground || promptInFlight || isDestroyed) return
        val activeStart = repository.loadActiveSession()?.rawStartEpochMillis
        val nowMillis = System.currentTimeMillis()
        val intent = pendingClockOutIntent
        val explicit = intent?.let {
            ClockOutPromptEvent(
                it.getLongExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, -1L),
                it.getLongExtra(GeofenceBroadcastReceiver.EXTRA_TIME_MILLIS, -1L)
            ).takeIf { event -> locationStore.isCurrentClockOutPrompt(event, activeStart, nowMillis) }
        }
        if (intent != null && explicit == null) pendingClockOutIntent = null
        val event = explicit ?: LocationNotificationHelper.activeClockOutPrompt(this)
            ?.takeIf { locationStore.shouldAutoShowClockOutPrompt(it, activeStart, nowMillis) }
            ?: return

        val page = webPageGeneration
        promptInFlight = true
        val script = """
            (() => {
              if (typeof window.__openManualClockOutPrompt !== 'function') return false;
              window.__openManualClockOutPrompt(${event.sessionStartMillis}, ${event.exitMillis});
              return true;
            })();
        """.trimIndent()
        webView.post {
            if (page != webPageGeneration || isDestroyed) return@post
            if (!isForeground || !locationStore.isCurrentClockOutPrompt(
                    event, repository.loadActiveSession()?.rawStartEpochMillis, System.currentTimeMillis()
                )
            ) {
                promptInFlight = false
                return@post
            }
            webView.evaluateJavascript(script) { result ->
                if (page != webPageGeneration || isDestroyed) return@evaluateJavascript
                promptInFlight = false
                if (result == "true") {
                    locationStore.markClockOutPromptShown(event)
                    if (pendingClockOutIntent === intent) pendingClockOutIntent = null
                } else if (attempt < 10) {
                    // Cold start: wait briefly for the React handler without consuming the prompt.
                    webView.postDelayed({ showPendingClockOutPrompt(attempt + 1) }, 200L)
                }
            }
        }
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    companion object {
        private const val LOCAL_ASSET_HOST = "appassets.androidplatform.net"
        private const val LOCAL_BUNDLE_URL =
            "https://appassets.androidplatform.net/assets/web/index.html"
    }
}
