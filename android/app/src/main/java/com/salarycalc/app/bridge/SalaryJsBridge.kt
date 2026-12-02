package com.salarycalc.app.bridge

import android.content.Context
import android.content.Intent
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import com.salarycalc.app.BuildConfig
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.widget.SalaryWidgetProvider
import org.json.JSONObject
import java.io.File

/**
 * WebView PWA ↔ Android SharedPreferences · 4×2 홈 위젯 양방향 브리지
 * JS 측에서 window.SalaryNativeBridge 로 호출
 */
class SalaryJsBridge(
    private val context: Context,
    private val repository: SalaryRepository,
    private val onShareIntent: (Intent) -> Unit
) {

    @JavascriptInterface
    fun getState(): String {
        return repository.exportFullStateJson()
    }

    @JavascriptInterface
    fun syncState(json: String): Boolean {
        val ok = repository.importFullStateJson(json)
        if (ok) {
            SalaryWidgetProvider.refreshAllWidgets(context)
        }
        return ok
    }

    @JavascriptInterface
    fun triggerWidgetRefresh() {
        SalaryWidgetProvider.refreshAllWidgets(context)
    }

    @JavascriptInterface
    fun shareBackupJson(json: String, filename: String): Boolean {
        return try {
            val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "salary_backup.json" }
            val dir = File(context.cacheDir, "backups").apply { mkdirs() }
            val outFile = File(dir, safeName)
            outFile.writeText(json, Charsets.UTF_8)

            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                outFile
            )
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "application/json"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, safeName)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            onShareIntent(Intent.createChooser(shareIntent, "월급 계산기 백업 저장 / 공유"))
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun getAppInfo(): String {
        return JSONObject().apply {
            put("platform", "android-bridge")
            put("versionName", BuildConfig.VERSION_NAME)
            put("widgetSupported", true)
        }.toString()
    }

    companion object {
        const val JS_BRIDGE_NAME = "SalaryNativeBridge"
    }
}
