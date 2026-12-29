package com.salarycalc.app.bridge

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import com.salarycalc.app.BuildConfig
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.domain.SalaryCalculator
import com.salarycalc.app.location.AttendanceNotificationHistory
import com.salarycalc.app.location.ClockOutPromptEvent
import com.salarycalc.app.location.LocationConfig
import com.salarycalc.app.location.LocationConfigStore
import com.salarycalc.app.location.LocationNotificationHelper
import com.salarycalc.app.location.WorkplaceGeofenceManager
import com.salarycalc.app.widget.SlimBarWidgetProvider
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.time.ZoneId

/**
 * WebView PWA ↔ Android SharedPreferences · 한 줄 홈 위젯 · 위치 Geofencing 양방향 브리지
 * JS 측에서 window.SalaryNativeBridge 로 호출
 */
class SalaryJsBridge(
    private val context: Context,
    private val repository: SalaryRepository,
    private val onShareIntent: (Intent) -> Unit,
    private val onRequestLocationPermissions: () -> Unit,
    private val onCaptureWorkplaceLocation: () -> Unit,
    private val onPushLocationStatus: (String) -> Unit
) {

    @JavascriptInterface
    fun getState(): String {
        return repository.exportFullStateJson()
    }

    @JavascriptInterface
    fun syncState(json: String): Boolean {
        val hadActive = repository.loadActiveSession() != null
        val ok = repository.importFullStateJson(json)
        if (ok) {
            val hasActive = repository.loadActiveSession() != null
            if (hadActive && !hasActive) {
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_IN)
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_OUT)
            }
            SlimBarWidgetProvider.refreshAllWidgets(context)
        }
        return ok
    }

    /** The location dialog never saves a whole-WebView snapshot for an attendance event. */
    @JavascriptInterface
    fun confirmGeofenceClockOut(
        sessionStartMillis: Long,
        exitMillis: Long,
        selectedEndMillis: Long,
        expectedRecognizedStartMillis: Long
    ): String {
        val nowMillis = System.currentTimeMillis()
        if (selectedEndMillis <= 0 || selectedEndMillis > nowMillis) return "invalid"
        val event = ClockOutPromptEvent(sessionStartMillis, exitMillis)
        val store = LocationConfigStore(context)
        val result = store.confirmCurrentClockOutPrompt(
            event, repository.loadActiveSession()?.rawStartEpochMillis
        ) {
            val active = repository.loadActiveSession()
            if (active == null || active.rawStartEpochMillis != sessionStartMillis ||
                active.recognizedStartEpochMillis != expectedRecognizedStartMillis
            ) {
                "stale"
            } else if (repository.clockOut(
                    endMillis = selectedEndMillis,
                    expectedStartMillis = sessionStartMillis,
                    expectedRecognizedStartMillis = expectedRecognizedStartMillis,
                    roundExplicitEnd = true
                ) != null
            ) {
                store.consumeClockOutPrompt(event)
                "saved"
            } else if (repository.loadActiveSession() != active) "stale" else "invalid"
        } ?: "stale"
        if (result == "saved") {
            val clockOutDate = Instant.ofEpochMilli(selectedEndMillis)
                .atZone(ZoneId.systemDefault()).toLocalDate()
            store.suppressAutoClockInForDate(clockOutDate)
            LocationNotificationHelper.cancelActiveClockOutPrompt(context, event)
            LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_IN)
            SlimBarWidgetProvider.refreshAllWidgets(context)
        }
        return result
    }

    @JavascriptInterface
    fun getPayDisplayAfterTax(): String {
        return context.getSharedPreferences(UI_PREFS, Context.MODE_PRIVATE)
            .getString(PAY_DISPLAY_AFTER_TAX, "").orEmpty()
    }

    @JavascriptInterface
    fun setPayDisplayAfterTax(afterTax: Boolean): Boolean {
        val ok = context.getSharedPreferences(UI_PREFS, Context.MODE_PRIVATE)
            .edit().putString(PAY_DISPLAY_AFTER_TAX, afterTax.toString()).commit()
        if (ok) SlimBarWidgetProvider.refreshAllWidgets(context)
        return ok
    }

    @JavascriptInterface
    fun triggerWidgetRefresh() {
        SlimBarWidgetProvider.refreshAllWidgets(context)
    }

    @JavascriptInterface
    fun shareBackupJson(json: String, filename: String): Boolean {
        if (json.length > 5_000_000) return false
        return try {
            val safeName =
                filename.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "salary_backup.json" }
            val dir = File(context.cacheDir, "backups").apply { mkdirs() }
            dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(2)?.forEach { it.delete() }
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
                clipData = android.content.ClipData.newRawUri(safeName, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            onShareIntent(Intent.createChooser(shareIntent, "월급 계산기 백업 저장 / 공유"))
            true
        } catch (_: Exception) {
            false
        }
    }

    /** 오늘 명세서 공유: 일반 텍스트를 안드로이드 공유 시트로 보낸다 (형식은 추후 확정). */
    @JavascriptInterface
    fun shareText(text: String, title: String): Boolean {
        if (text.isBlank() || text.length > 10_000) return false
        return try {
            val safeTitle = title.take(80).ifBlank { "오늘 명세서" }
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, text)
                putExtra(Intent.EXTRA_SUBJECT, safeTitle)
            }
            onShareIntent(Intent.createChooser(shareIntent, safeTitle))
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun getNotificationHistory(): String =
        AttendanceNotificationHistory.readJson(context)

    @JavascriptInterface
    fun clearNotificationHistory(): Boolean =
        AttendanceNotificationHistory.clear(context)

    @JavascriptInterface
    fun getLocationConfig(): String {
        return LocationConfigStore(context).exportStatusJson()
    }

    @JavascriptInterface
    fun saveLocationConfig(json: String): Boolean {
        return try {
            val obj = JSONObject(json)
            val store = LocationConfigStore(context)
            val prev = store.load()
            val rawLat = obj.optDouble("latitude", prev.latitude)
            val rawLng = obj.optDouble("longitude", prev.longitude)
            if (!rawLat.isFinite() || rawLat !in -90.0..90.0 || !rawLng.isFinite() || rawLng !in -180.0..180.0) {
                return false
            }
            val next = LocationConfig(
                enabled = obj.optBoolean("enabled", prev.enabled),
                mode = obj.optString("mode", prev.mode),
                latitude = rawLat,
                longitude = rawLng,
                radiusMeters = obj.optInt("radiusMeters", prev.radiusMeters).coerceIn(50, 1000),
                clockInUnitMinutes = obj.optInt("clockInUnitMinutes", prev.clockInUnitMinutes).coerceIn(5, 60),
                clockOutUnitMinutes = obj.optInt("clockOutUnitMinutes", prev.clockOutUnitMinutes).coerceIn(5, 60),
                notifyOnAutoClockIn = obj.optBoolean("notifyOnAutoClockIn", prev.notifyOnAutoClockIn),
                notifyOnExit = obj.optBoolean("notifyOnExit", prev.notifyOnExit),
                skipLunchExit = obj.optBoolean("skipLunchExit", prev.skipLunchExit),
                skipWeekendAndHoliday = obj.optBoolean("skipWeekendAndHoliday", prev.skipWeekendAndHoliday),
                ongoingWorkNotification = obj.optBoolean("ongoingWorkNotification", prev.ongoingWorkNotification),
                lastEventEpochMillis = prev.lastEventEpochMillis
            )
            store.save(next)
            LocationNotificationHelper.activeClockOutPrompt(context)?.let { event ->
                if (!store.isCurrentClockOutPrompt(event, repository.loadActiveSession()?.rawStartEpochMillis, System.currentTimeMillis())) {
                    LocationNotificationHelper.cancelActiveClockOutPrompt(context, event)
                }
            }
            SlimBarWidgetProvider.refreshAllWidgets(context)
            val needsGeofenceSync =
                prev.enabled != next.enabled ||
                    prev.latitude != next.latitude ||
                    prev.longitude != next.longitude ||
                    prev.radiusMeters != next.radiusMeters
            if (needsGeofenceSync) {
                WorkplaceGeofenceManager.syncGeofence(context, initialEnter = next.enabled) { _, msg ->
                    onPushLocationStatus(store.exportStatusJson(msg))
                }
            } else {
                onPushLocationStatus(store.exportStatusJson())
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun suppressAutoClockInForDate(isoDate: String): Boolean {
        return LocationConfigStore(context).suppressAutoClockInForDateString(isoDate)
    }

    @JavascriptInterface
    fun requestLocationPermissions() {
        onRequestLocationPermissions()
    }

    @JavascriptInterface
    fun openBatteryOptimizationSettings(): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            try {
                val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallback)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    @JavascriptInterface
    fun captureCurrentLocationAsWorkplace() {
        onCaptureWorkplaceLocation()
    }

    @JavascriptInterface
    fun checkWorkplaceDistance() {
        val store = LocationConfigStore(context)
        WorkplaceGeofenceManager.checkWorkplaceDistance(context) { message ->
            val status = JSONObject(store.exportStatusJson()).put("workplaceCheckMessage", message)
            onPushLocationStatus(status.toString())
        }
    }

    @JavascriptInterface
    fun getAttendanceNotificationText(): String = LocationConfigStore(context).notificationText().toString()

    @JavascriptInterface
    fun saveAttendanceNotificationText(json: String): Boolean =
        runCatching { LocationConfigStore(context).saveNotificationText(json) }.getOrDefault(false)

    @JavascriptInterface
    fun sendTestExitNotification(): Boolean {
        val store = LocationConfigStore(context)
        if (!store.hasNotificationPermission()) {
            onPushLocationStatus(store.exportStatusJson("먼저 알림 권한을 허용해 주세요."))
            return false
        }
        val cfg = store.load()
        val now = System.currentTimeMillis()
        val (earlierSlot, nearSlot) = SalaryCalculator.computeExitQuarterOptions(now, cfg.clockOutUnitMinutes)
        if (cfg.notifyOnExit) {
            LocationNotificationHelper.showExitQuarterPromptNotification(
                context = context,
                exitMillis = now,
                earlierSlotMillis = earlierSlot,
                nearSlotMillis = nearSlot
            )
        } else {
            LocationNotificationHelper.showAutoClockOutNotification(
                context = context,
                rawStartMillis = 0L,
                endMillis = nearSlot,
                isTest = true
            )
        }
        return true
    }

    @JavascriptInterface
    fun getAppInfo(): String {
        return JSONObject().apply {
            put("platform", "android-bridge")
            put("versionName", BuildConfig.VERSION_NAME)
            put("widgetSupported", true)
            put("locationSupported", true)
            put("breakBreakdownSupported", true)
        }.toString()
    }

    companion object {
        const val JS_BRIDGE_NAME = "SalaryNativeBridge"
        internal const val UI_PREFS = "salary_ui_preferences"
        internal const val PAY_DISPLAY_AFTER_TAX = "pay_display_after_tax"
    }
}
