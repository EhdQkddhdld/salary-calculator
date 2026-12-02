package com.salarycalc.app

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
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.WebViewAssetLoader
import com.salarycalc.app.bridge.SalaryJsBridge
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.widget.SalaryWidgetProvider
import org.json.JSONObject

/**
 * 경량 하이브리드 WebView 컨테이너 Activity
 * - 온라인: GitHub Pages PWA 최신 버전 로드 (APK 재설치 없이 자동 최신화)
 * - 오프라인/로드 실패: APK assets/web 내장 정적 번들로 자동 fallback
 * - 4×2 홈 위젯과 SharedPreferences + JS Bridge 양방향 실시간 동기화
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var repository: SalaryRepository
    private var loadedFallback = false
    private var pageReady = false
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

    private val widgetStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == SalaryWidgetProvider.ACTION_STATE_CHANGED) {
                pushNativeStateToWebView()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        repository = SalaryRepository(this)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1120"))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                cacheMode = WebSettings.LOAD_DEFAULT
                allowFileAccess = false
                allowContentAccess = true
                useWideViewPort = true
                loadWithOverviewMode = true
            }

            addJavascriptInterface(
                SalaryJsBridge(this@MainActivity, repository) { shareIntent ->
                    runOnUiThread { startActivity(shareIntent) }
                },
                SalaryJsBridge.JS_BRIDGE_NAME
            )

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pageReady = true
                    pushNativeStateToWebView()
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

        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        val filter = IntentFilter(SalaryWidgetProvider.ACTION_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(widgetStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(widgetStateReceiver, filter)
        }

        if (isNetworkAvailable()) {
            webView.loadUrl(BuildConfig.WEBAPP_URL)
        } else {
            loadOfflineFallback()
        }
    }

    override fun onResume() {
        super.onResume()
        SalaryWidgetProvider.refreshAllWidgets(this)
        if (pageReady) {
            pushNativeStateToWebView()
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(widgetStateReceiver)
        } catch (_: Exception) {
            // already unregistered
        }
        webView.destroy()
        super.onDestroy()
    }

    private fun loadOfflineFallback() {
        loadedFallback = true
        webView.loadUrl(OFFLINE_FALLBACK_URL)
    }

    private fun pushNativeStateToWebView() {
        val stateJson = repository.exportFullStateJson()
        val quoted = JSONObject.quote(stateJson)
        val script = "window.__onNativeStateUpdated && window.__onNativeStateUpdated($quoted);"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    companion object {
        private const val OFFLINE_FALLBACK_URL =
            "https://appassets.androidplatform.net/assets/web/index.html"
    }
}
