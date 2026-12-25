package com.salarycalc.app.location

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.domain.KoreanHolidays
import com.salarycalc.app.domain.SalaryCalculator
import com.salarycalc.app.widget.SlimBarWidgetProvider
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class GeofenceBroadcastReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_GEOFENCE_EVENT -> handleGeofenceEvent(context, intent)
            ACTION_LOC_CLOCK_IN -> {
                val repo = SalaryRepository(context)
                val nowMillis = System.currentTimeMillis()
                val rawMillis = intent.getLongExtra(EXTRA_TIME_MILLIS, nowMillis)
                if (repo.loadActiveSession() == null &&
                    rawMillis > 0L &&
                    kotlin.math.abs(nowMillis - rawMillis) <= 86_400_000L
                ) {
                    val config = LocationConfigStore(context).load()
                    val settings = repo.loadSettings()
                    val arrivalDate = java.time.Instant.ofEpochMilli(rawMillis)
                        .atZone(java.time.ZoneId.systemDefault()).toLocalDate()
                    val isHoliday = KoreanHolidays.isWeekendOrHoliday(arrivalDate)
                    val snapped = SalaryCalculator.snapClockInWithUnit(
                        rawMillis,
                        isHoliday,
                        settings,
                        config.clockInUnitMinutes
                    )
                    val session = repo.clockInIfIdle(
                        isHoliday = isHoliday,
                        nowMillis = rawMillis,
                        overrideRecognizedMillis = snapped
                    )
                    if (session != null) notifyAppAndWidget(context)
                }
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_IN)
            }
            ACTION_LOC_CANCEL_CLOCK_IN -> {
                val repo = SalaryRepository(context)
                val sessionStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                if (!repo.cancelClockIn(sessionStart)) return
                val canceledDate = if (sessionStart > 0L) {
                    Instant.ofEpochMilli(sessionStart).atZone(ZoneId.systemDefault()).toLocalDate()
                } else {
                    LocalDate.now()
                }
                LocationConfigStore(context).suppressAutoClockInForDate(canceledDate)
                notifyAppAndWidget(context)
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_IN)
            }
            ACTION_LOC_TEST_CLOCK_OUT ->
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_TEST_CLOCK_OUT)
            ACTION_LOC_CLOCK_OUT_AT -> {
                val repo = SalaryRepository(context)
                val sessionStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                val exitEventMillis = intent.getLongExtra(EXTRA_EXIT_EVENT_MILLIS, -1L)
                val event = ClockOutPromptEvent(sessionStart, exitEventMillis)
                val chosenMillis = intent.getLongExtra(EXTRA_TIME_MILLIS, -1L)
                if (chosenMillis <= 0L || chosenMillis > exitEventMillis) return
                val store = LocationConfigStore(context)
                val record = store.confirmCurrentClockOutPrompt(
                    event, repo.loadActiveSession()?.rawStartEpochMillis
                ) {
                    repo.clockOut(endMillis = chosenMillis, expectedStartMillis = sessionStart)
                        ?.also { store.consumeClockOutPrompt(event) }
                } ?: return
                val clockOutDate = Instant.ofEpochMilli(record.endEpochMillis)
                    .atZone(ZoneId.systemDefault()).toLocalDate()
                store.suppressAutoClockInForDate(clockOutDate)
                notifyAppAndWidget(context)
                LocationNotificationHelper.clockOutBeforeStartWarning(
                    context, record.recognizedStartEpochMillis, record.endEpochMillis
                )?.let { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                LocationNotificationHelper.cancelActiveClockOutPrompt(context, event)
            }
            ACTION_LOC_CANCEL_CLOCK_OUT -> {
                val repo = SalaryRepository(context)
                val sessionStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                val endMillis = intent.getLongExtra(EXTRA_TIME_MILLIS, -1L)
                if (repo.undoClockOut(sessionStart, endMillis)) {
                    LocationConfigStore(context).clearSuppressedAutoClockInDate()
                    notifyAppAndWidget(context)
                    if (LocationNotificationHelper.activeClockOutPrompt(context) == null) {
                        LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_OUT)
                    }
                }
            }
        }
    }

    private fun handleGeofenceEvent(context: Context, intent: Intent) {
        val event = GeofencingEvent.fromIntent(intent) ?: return
        val store = LocationConfigStore(context)
        val config = store.load()
        if (!config.enabled) return
        if (event.hasError()) {
            store.recordGeofenceError(event.errorCode)
            return
        }

        val triggerLocation = event.triggeringLocation
        if (triggerLocation != null &&
            !GeofenceGuard.isAccuracyAcceptable(
                hasAccuracy = triggerLocation.hasAccuracy(),
                accuracyMeters = triggerLocation.accuracy,
                radiusMeters = config.radiusMeters
            )
        ) {
            return
        }

        val nowMillis = System.currentTimeMillis()
        val repo = SalaryRepository(context)
        val active = repo.loadActiveSession()
        val today = Instant.ofEpochMilli(nowMillis).atZone(ZoneId.systemDefault()).toLocalDate()

        when (event.geofenceTransition) {
            Geofence.GEOFENCE_TRANSITION_ENTER,
            Geofence.GEOFENCE_TRANSITION_DWELL -> {
                store.recordGeofenceTransition(entered = true, nowMillis = nowMillis)
                LocationNotificationHelper.cancelActiveClockOutPrompt(context)
                if (active != null) {
                    SlimBarWidgetProvider.refreshAllWidgets(context)
                    return
                }
                if (GeofenceGuard.shouldSkipAutoClockIn(
                        date = today,
                        skipWeekendAndHoliday = config.skipWeekendAndHoliday,
                        suppressedDate = store.getSuppressedAutoClockInDate()
                    )
                ) {
                    return
                }
                if (nowMillis - config.lastEventEpochMillis < COOLDOWN_MILLIS) return
                store.markEventTimestamp(nowMillis)

                val settings = repo.loadSettings()
                val isHoliday = KoreanHolidays.isWeekendOrHoliday(today)
                val snapped = SalaryCalculator.snapClockInWithUnit(
                    nowMillis,
                    isHoliday,
                    settings,
                    config.clockInUnitMinutes
                )

                if (config.mode == LocationConfig.MODE_AUTO_IN_PROMPT_OUT) {
                    val session = repo.clockInIfIdle(
                        isHoliday = isHoliday,
                        nowMillis = nowMillis,
                        overrideRecognizedMillis = snapped
                    ) ?: return
                    notifyAppAndWidget(context)
                    if (config.notifyOnAutoClockIn) {
                        LocationNotificationHelper.showAutoClockInNotification(
                            context,
                            session.rawStartEpochMillis,
                            session.recognizedStartEpochMillis
                        )
                    }
                } else {
                    LocationNotificationHelper.showArrivalPromptNotification(
                        context,
                        nowMillis,
                        snapped
                    )
                }
            }
            Geofence.GEOFENCE_TRANSITION_EXIT -> {
                if (config.skipLunchExit && GeofenceGuard.isLunchWindow(nowMillis, repo.loadSettings())) return
                store.recordGeofenceTransition(entered = false, nowMillis = nowMillis)
                LocationNotificationHelper.cancelActiveClockOutPrompt(context)
                if (active == null) return

                val (earlierSlot, nearSlot) = SalaryCalculator.computeExitQuarterOptions(
                    nowMillis,
                    config.clockOutUnitMinutes
                )
                store.markEventTimestamp(nowMillis)

                if (!config.notifyOnExit) {
                    val record = repo.clockOut(
                        endMillis = nearSlot,
                        expectedStartMillis = active.rawStartEpochMillis
                    ) ?: return
                    notifyAppAndWidget(context)
                    LocationNotificationHelper.showAutoClockOutNotification(
                        context,
                        rawStartMillis = record.rawStartEpochMillis,
                        endMillis = record.endEpochMillis,
                        recognizedStartMillis = record.recognizedStartEpochMillis
                    )
                    return
                }

                LocationNotificationHelper.showExitQuarterPromptNotification(
                    context = context,
                    exitMillis = nowMillis,
                    earlierSlotMillis = earlierSlot,
                    nearSlotMillis = nearSlot,
                    session = active
                )
                // Suppress only if the exit prompt was actually posted for the active session.
                SlimBarWidgetProvider.refreshAllWidgets(context)
            }
        }
    }

    // Lunch window logic delegated to GeofenceGuard.isLunchWindow(nowMillis, settings).

    private fun notifyAppAndWidget(context: Context) {
        SlimBarWidgetProvider.refreshAllWidgets(context)
        val notifyIntent = Intent(SlimBarWidgetProvider.ACTION_STATE_CHANGED).apply {
            setPackage(context.packageName)
        }
        context.sendBroadcast(notifyIntent)
    }

    companion object {
        const val ACTION_GEOFENCE_EVENT = "com.salarycalc.app.ACTION_GEOFENCE_EVENT"
        const val ACTION_LOC_CLOCK_IN = "com.salarycalc.app.ACTION_LOC_CLOCK_IN"
        const val ACTION_LOC_CANCEL_CLOCK_IN = "com.salarycalc.app.ACTION_LOC_CANCEL_CLOCK_IN"
        const val ACTION_LOC_CLOCK_OUT_AT = "com.salarycalc.app.ACTION_LOC_CLOCK_OUT_AT"
        const val ACTION_LOC_CANCEL_CLOCK_OUT = "com.salarycalc.app.ACTION_LOC_CANCEL_CLOCK_OUT"
        const val ACTION_LOC_TEST_CLOCK_OUT = "com.salarycalc.app.ACTION_LOC_TEST_CLOCK_OUT"
        const val EXTRA_TIME_MILLIS = "extra_time_millis"
        const val EXTRA_SESSION_START_MILLIS = "extra_session_start_millis"
        const val EXTRA_EXIT_EVENT_MILLIS = "extra_exit_event_millis"
        private const val COOLDOWN_MILLIS = 15 * 60_000L
    }
}

/**
 * 지오펜스 오작동 방어를 위한 순수 가드 로직 (단위 테스트 대상).
 */
object GeofenceGuard {
    const val DEFAULT_LUNCH_BUFFER_MINUTES = 30
    const val MIN_MAX_ACCURACY_METERS = 100f

    fun isAccuracyAcceptable(
        hasAccuracy: Boolean,
        accuracyMeters: Float,
        radiusMeters: Int
    ): Boolean {
        if (!hasAccuracy) return true
        if (!accuracyMeters.isFinite() || accuracyMeters <= 0f) return false
        val maxAllowed = maxOf(MIN_MAX_ACCURACY_METERS, radiusMeters * 0.75f)
        return accuracyMeters <= maxAllowed
    }

    fun shouldSkipAutoClockIn(
        date: LocalDate,
        skipWeekendAndHoliday: Boolean,
        suppressedDate: String?
    ): Boolean {
        if (suppressedDate != null && suppressedDate == date.toString()) return true
        if (skipWeekendAndHoliday && KoreanHolidays.isWeekendOrHoliday(date)) return true
        return false
    }

    fun isLunchWindow(
        nowMillis: Long,
        settings: SalarySettings,
        bufferMinutes: Int = DEFAULT_LUNCH_BUFFER_MINUTES,
        zoneId: ZoneId = ZoneId.systemDefault()
    ): Boolean {
        val zdt = Instant.ofEpochMilli(nowMillis).atZone(zoneId)
        val totalMin = zdt.hour * 60 + zdt.minute
        val lunchStartMin = settings.lunchStartHour * 60 + settings.lunchStartMinute
        val lunchEndMin = settings.lunchEndHour * 60 + settings.lunchEndMinute
        val safeBuffer = bufferMinutes.coerceIn(0, 120)
        val start = ((lunchStartMin - safeBuffer) % 1440 + 1440) % 1440
        val end = ((lunchEndMin + safeBuffer) % 1440 + 1440) % 1440
        return if (start <= end) {
            totalMin in start..end
        } else {
            totalMin >= start || totalMin <= end
        }
    }
}
