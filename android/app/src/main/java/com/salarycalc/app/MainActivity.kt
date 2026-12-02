package com.salarycalc.app

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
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
 * 완전 오프라인 · 무권한(권한 0개) 하이브리드 WebView 컨테이너 Activity
 * - APK 내장 assets/web 정적 번들만 WebViewAssetLoader로 로컬 로드 (외부 네트워크 요청 완전 차단)
 * - 4×2 홈 화면 위젯과 SharedPreferences + JS Bridge 양방향 실시간 동기화
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var repository: SalaryRepository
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
                blockNetworkLoads = true
                cacheMode = WebSettings.LOAD_NO_CACHE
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
                    if (request.url.host == LOCAL_ASSET_HOST) {
                        return assetLoader.shouldInterceptRequest(request.url)
                    }
                    return WebResourceResponse("text/plain", "utf-8", null)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    return request.url.host != LOCAL_ASSET_HOST
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pageReady = true
                    pushNativeStateToWebView()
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

        webView.loadUrl(LOCAL_BUNDLE_URL)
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

    private fun pushNativeStateToWebView() {
        val stateJson = repository.exportFullStateJson()
        val quoted = JSONObject.quote(stateJson)
        val script = "window.__onNativeStateUpdated && window.__onNativeStateUpdated($quoted);"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    companion object {
        private const val LOCAL_ASSET_HOST = "appassets.androidplatform.net"
        private const val LOCAL_BUNDLE_URL =
            "https://appassets.androidplatform.net/assets/web/index.html"
    }
}
