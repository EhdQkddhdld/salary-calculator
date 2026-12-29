package com.salarycalc.app.location

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import androidx.core.content.ContextCompat
import com.salarycalc.app.BuildConfig
import org.json.JSONObject
import java.time.LocalDate

data class LocationConfig(
    val enabled: Boolean = false,
    /**
     * AUTO_IN_PROMPT_OUT: 도착 시 지정 단위 자동 출근 + 이탈 시 지정 단위 2개 시각 선택 알림
     * PROMPT_BOTH: 도착/이탈 모두 알림 버튼으로 확인
     */
    val mode: String = MODE_AUTO_IN_PROMPT_OUT,
    val latitude: Double = 0.0,
    val longitude: Double = 0.0,
    val radiusMeters: Int = 200,
    val clockInUnitMinutes: Int = 30,
    val clockOutUnitMinutes: Int = 15,
    val notifyOnAutoClockIn: Boolean = true,
    val notifyOnExit: Boolean = true,
    val skipLunchExit: Boolean = true,
    val skipWeekendAndHoliday: Boolean = true,
    val ongoingWorkNotification: Boolean = false,
    val lastEventEpochMillis: Long = 0L
) {
    val hasWorkplace: Boolean
        get() = latitude != 0.0 || longitude != 0.0

    companion object {
        const val MODE_AUTO_IN_PROMPT_OUT = "AUTO_IN_PROMPT_OUT"
        const val MODE_PROMPT_BOTH = "PROMPT_BOTH"
    }
}

class LocationConfigStore(private val context: Context) {

    private val prefs =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun load(): LocationConfig {
        val raw = prefs.getString(KEY_CONFIG, null) ?: return LocationConfig()
        return try {
            val obj = JSONObject(raw)
            LocationConfig(
                enabled = obj.optBoolean("enabled", false),
                mode = obj.optString("mode", LocationConfig.MODE_AUTO_IN_PROMPT_OUT),
                latitude = obj.optDouble("latitude", 0.0),
                longitude = obj.optDouble("longitude", 0.0),
                radiusMeters = obj.optInt("radiusMeters", 200).coerceIn(50, 1000),
                clockInUnitMinutes = obj.optInt("clockInUnitMinutes", 30).coerceIn(5, 60),
                clockOutUnitMinutes = obj.optInt("clockOutUnitMinutes", 15).coerceIn(5, 60),
                notifyOnAutoClockIn = obj.optBoolean("notifyOnAutoClockIn", true),
                notifyOnExit = obj.optBoolean("notifyOnExit", true),
                skipLunchExit = obj.optBoolean("skipLunchExit", true),
                skipWeekendAndHoliday = obj.optBoolean("skipWeekendAndHoliday", true),
                ongoingWorkNotification = obj.optBoolean("ongoingWorkNotification", false),
                lastEventEpochMillis = obj.optLong("lastEventEpochMillis", 0L)
            )
        } catch (_: Exception) {
            LocationConfig()
        }
    }

    fun save(config: LocationConfig) = synchronized(clockOutPromptLock) {
        val previous = load()
        val obj = JSONObject().apply {
            put("enabled", config.enabled)
            put("mode", config.mode)
            put("latitude", config.latitude)
            put("longitude", config.longitude)
            put("radiusMeters", config.radiusMeters.coerceIn(50, 1000))
            put("clockInUnitMinutes", config.clockInUnitMinutes.coerceIn(5, 60))
            put("clockOutUnitMinutes", config.clockOutUnitMinutes.coerceIn(5, 60))
            put("notifyOnAutoClockIn", config.notifyOnAutoClockIn)
            put("notifyOnExit", config.notifyOnExit)
            put("skipLunchExit", config.skipLunchExit)
            put("skipWeekendAndHoliday", config.skipWeekendAndHoliday)
            put("ongoingWorkNotification", config.ongoingWorkNotification)
            put("lastEventEpochMillis", config.lastEventEpochMillis)
        }
        val editor = prefs.edit().putString(KEY_CONFIG, obj.toString())
        if (!config.enabled || !config.notifyOnExit ||
            previous.latitude != config.latitude || previous.longitude != config.longitude ||
            previous.radiusMeters != config.radiusMeters ||
            previous.clockOutUnitMinutes != config.clockOutUnitMinutes
        ) editor.remove(KEY_PENDING_CLOCK_OUT)
        editor.commit()
        Unit
    }

    fun notificationText(): JSONObject = runCatching {
        JSONObject(prefs.getString("attendance_notification_text", "{}") ?: "{}")
    }.getOrElse { JSONObject() }

    fun saveNotificationText(json: String): Boolean = runCatching {
        val input = JSONObject(json)
        val text = JSONObject()
        for (key in listOf("inTitle", "inBody", "outTitle", "outBody")) {
            val limit = if (key.endsWith("Title")) 80 else 240
            text.put(key, input.optString(key, "").trim().take(limit))
        }
        prefs.edit().putString("attendance_notification_text", text.toString()).commit()
    }.getOrDefault(false)

    fun markEventTimestamp(nowMillis: Long = System.currentTimeMillis()) = synchronized(clockOutPromptLock) {
        save(load().copy(lastEventEpochMillis = nowMillis))
    }

    fun suppressAutoClockInForDate(date: LocalDate = LocalDate.now()): Boolean =
        suppressAutoClockInForDateString(date.toString())

    fun suppressAutoClockInForDateString(isoDate: String): Boolean = synchronized(clockOutPromptLock) {
        val valid = runCatching { LocalDate.parse(isoDate).toString() }.getOrNull() ?: return false
        prefs.edit().putString(KEY_SUPPRESSED_AUTO_CLOCK_IN_DATE, valid).commit()
    }

    fun getSuppressedAutoClockInDate(): String? = synchronized(clockOutPromptLock) {
        prefs.getString(KEY_SUPPRESSED_AUTO_CLOCK_IN_DATE, null)
    }

    fun clearSuppressedAutoClockInDate(): Boolean = synchronized(clockOutPromptLock) {
        prefs.edit().remove(KEY_SUPPRESSED_AUTO_CLOCK_IN_DATE).commit()
    }

    fun isAutoClockInSuppressed(date: LocalDate): Boolean =
        getSuppressedAutoClockInDate() == date.toString()

    fun hasRegisteredCurrentVersion(): Boolean =
        prefs.getInt("geofence_registered_version", 0) == BuildConfig.VERSION_CODE

    fun invalidateGeofenceRegistration() {
        prefs.edit().remove("geofence_registered_version").commit()
    }

    fun recordGeofenceRegistration(registered: Boolean, message: String) {
        prefs.edit()
            .putInt("geofence_registered_version", if (registered) BuildConfig.VERSION_CODE else 0)
            .putLong("geofence_registration_at", System.currentTimeMillis())
            .putString("geofence_registration_message", message)
            .commit()
    }

    fun recordGeofenceTransition(entered: Boolean, nowMillis: Long) = synchronized(clockOutPromptLock) {
        prefs.edit()
            .putString("geofence_transition", if (entered) "enter" else "exit")
            .putLong("geofence_transition_at", nowMillis)
            .remove(KEY_PENDING_CLOCK_OUT)
            .commit()
    }

    private fun lastExitMillis() =
        prefs.getLong("geofence_transition_at", -1L).takeIf {
            prefs.getString("geofence_transition", null) == "exit"
        }

    private fun LocationConfig.promptEnabled() = enabled && notifyOnExit && hasWorkplace

    internal fun armClockOutPrompt(event: ClockOutPromptEvent): Boolean = synchronized(clockOutPromptLock) {
        if (!load().promptEnabled() || lastExitMillis() != event.exitMillis ||
            !event.matches(event.sessionStartMillis, System.currentTimeMillis())
        ) return false
        prefs.edit().putString(KEY_PENDING_CLOCK_OUT, event.token).commit()
    }

    internal fun isCurrentClockOutPrompt(event: ClockOutPromptEvent, activeStartMillis: Long?, nowMillis: Long): Boolean =
        synchronized(clockOutPromptLock) {
            event.isCurrent(
                activeStartMillis, nowMillis, load().promptEnabled(),
                lastExitMillis(), prefs.getString(KEY_PENDING_CLOCK_OUT, null)
            )
        }

    internal fun shouldAutoShowClockOutPrompt(event: ClockOutPromptEvent, activeStartMillis: Long?, nowMillis: Long): Boolean =
        synchronized(clockOutPromptLock) {
            event.shouldAutoShow(
                activeStartMillis, nowMillis, load().promptEnabled(),
                lastExitMillis(), prefs.getString(KEY_PENDING_CLOCK_OUT, null),
                prefs.getString("shown_clock_out_prompt", null)
            )
        }

    internal fun markClockOutPromptShown(event: ClockOutPromptEvent) = synchronized(clockOutPromptLock) {
        if (prefs.getString(KEY_PENDING_CLOCK_OUT, null) == event.token) {
            prefs.edit().putString("shown_clock_out_prompt", event.token).apply()
        }
    }

    internal fun consumeClockOutPrompt(event: ClockOutPromptEvent) = synchronized(clockOutPromptLock) {
        if (prefs.getString(KEY_PENDING_CLOCK_OUT, null) == event.token) {
            prefs.edit().remove(KEY_PENDING_CLOCK_OUT).commit()
        }
    }

    /** Keep the exit token current through the repository's separate, atomic session check and write. */
    internal fun <T> confirmCurrentClockOutPrompt(
        event: ClockOutPromptEvent,
        activeStartMillis: Long?,
        action: () -> T
    ): T? = synchronized(clockOutPromptLock) {
        if (!isCurrentClockOutPrompt(event, activeStartMillis, System.currentTimeMillis())) return null
        action()
    }

    fun recordGeofenceError(errorCode: Int) {
        prefs.edit()
            .remove("geofence_registered_version")
            .putLong("geofence_error_at", System.currentTimeMillis())
            .putInt("geofence_error_code", errorCode)
            .commit()
    }

    fun hasFineLocationPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun hasBackgroundLocationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            hasFineLocationPermission()
        }
    }

    fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return try {
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } catch (_: Exception) {
            false
        }
    }

    fun exportStatusJson(message: String? = null): String {
        val cfg = load()
        return JSONObject().apply {
            put("enabled", cfg.enabled)
            put("mode", cfg.mode)
            put("latitude", cfg.latitude)
            put("longitude", cfg.longitude)
            put("hasWorkplace", cfg.hasWorkplace)
            put("radiusMeters", cfg.radiusMeters)
            put("clockInUnitMinutes", cfg.clockInUnitMinutes)
            put("clockOutUnitMinutes", cfg.clockOutUnitMinutes)
            put("notifyOnAutoClockIn", cfg.notifyOnAutoClockIn)
            put("notifyOnExit", cfg.notifyOnExit)
            put("skipLunchExit", cfg.skipLunchExit)
            put("skipWeekendAndHoliday", cfg.skipWeekendAndHoliday)
            put("suppressedAutoClockInDate", getSuppressedAutoClockInDate())
            put("ongoingWorkNotification", cfg.ongoingWorkNotification)
            put("fineGranted", hasFineLocationPermission())
            put("backgroundGranted", hasBackgroundLocationPermission())
            put("notificationGranted", hasNotificationPermission())
            put("batteryOptimizationIgnored", isIgnoringBatteryOptimizations())
            put("geofenceRegistrationAt", prefs.getLong("geofence_registration_at", 0L))
            put("geofenceRegistrationMessage", prefs.getString("geofence_registration_message", null))
            put("geofenceTransitionAt", prefs.getLong("geofence_transition_at", 0L))
            put("geofenceTransition", prefs.getString("geofence_transition", null))
            put("geofenceErrorAt", prefs.getLong("geofence_error_at", 0L))
            put("geofenceErrorCode", prefs.getInt("geofence_error_code", 0))
            if (message != null) put("message", message)
        }.toString()
    }

    companion object {
        private const val PREFS_NAME = "salary_location_prefs"
        private const val KEY_CONFIG = "location_config_json"
        private const val KEY_PENDING_CLOCK_OUT = "pending_clock_out_prompt"
        private const val KEY_SUPPRESSED_AUTO_CLOCK_IN_DATE = "suppressed_auto_clock_in_date"
        private val clockOutPromptLock = Any()
    }
}
