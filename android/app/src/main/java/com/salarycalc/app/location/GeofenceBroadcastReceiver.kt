package com.salarycalc.app.location

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.salarycalc.app.data.SalaryRepository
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
                if (repo.loadActiveSession() == null) {
                    val config = LocationConfigStore(context).load()
                    val settings = repo.loadSettings()
                    val rawMillis = intent.getLongExtra(EXTRA_TIME_MILLIS, System.currentTimeMillis())
                    val isHoliday = SalaryCalculator.isWeekend(LocalDate.now())
                    val snapped = SalaryCalculator.snapClockInWithUnit(
                        rawMillis,
                        isHoliday,
                        settings,
                        config.clockInUnitMinutes
                    )
                    repo.clockIn(
                        isHoliday = isHoliday,
                        nowMillis = rawMillis,
                        overrideRecognizedMillis = snapped
                    )
                    notifyAppAndWidget(context)
                }
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_IN)
            }
            ACTION_LOC_CANCEL_CLOCK_IN -> {
                val repo = SalaryRepository(context)
                val sessionStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                if (!repo.cancelClockIn(sessionStart)) return
                notifyAppAndWidget(context)
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_IN)
            }
            ACTION_LOC_TEST_CLOCK_OUT ->
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_TEST_CLOCK_OUT)
            ACTION_LOC_CLOCK_OUT_AT -> {
                val repo = SalaryRepository(context)
                val sessionStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                if (repo.loadActiveSession()?.rawStartEpochMillis != sessionStart) return
                val chosenMillis = intent.getLongExtra(EXTRA_TIME_MILLIS, -1L)
                val record = repo.clockOut(endMillis = chosenMillis, expectedStartMillis = sessionStart)
                if (record != null) {
                    notifyAppAndWidget(context)
                    LocationNotificationHelper.clockOutBeforeStartWarning(
                        context, record.recognizedStartEpochMillis, record.endEpochMillis
                    )?.let { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                }
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_OUT)
            }
            ACTION_LOC_CANCEL_CLOCK_OUT -> {
                val repo = SalaryRepository(context)
                val sessionStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                val endMillis = intent.getLongExtra(EXTRA_TIME_MILLIS, -1L)
                if (repo.undoClockOut(sessionStart, endMillis)) {
                    notifyAppAndWidget(context)
                }
                LocationNotificationHelper.cancel(context, LocationNotificationHelper.NOTIF_ID_CLOCK_OUT)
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

        val nowMillis = System.currentTimeMillis()
        val repo = SalaryRepository(context)
        val active = repo.loadActiveSession()

        when (event.geofenceTransition) {
            Geofence.GEOFENCE_TRANSITION_ENTER -> {
                store.recordGeofenceTransition(entered = true, nowMillis = nowMillis)
                if (active != null) return
                if (nowMillis - config.lastEventEpochMillis < COOLDOWN_MILLIS) return
                store.markEventTimestamp(nowMillis)

                val settings = repo.loadSettings()
                val isHoliday = SalaryCalculator.isWeekend(LocalDate.now())
                val snapped = SalaryCalculator.snapClockInWithUnit(
                    nowMillis,
                    isHoliday,
                    settings,
                    config.clockInUnitMinutes
                )

                if (config.mode == LocationConfig.MODE_AUTO_IN_PROMPT_OUT) {
                    val session = repo.clockIn(
                        isHoliday = isHoliday,
                        nowMillis = nowMillis,
                        overrideRecognizedMillis = snapped
                    )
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
                store.recordGeofenceTransition(entered = false, nowMillis = nowMillis)
                if (active == null) return
                if (config.skipLunchExit && isLunchWindow(nowMillis)) return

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
            }
        }
    }

    private fun isLunchWindow(nowMillis: Long): Boolean {
        val zdt = Instant.ofEpochMilli(nowMillis).atZone(ZoneId.systemDefault())
        val totalMin = zdt.hour * 60 + zdt.minute
        return totalMin in (11 * 60 + 30)..(13 * 60 + 30)
    }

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
        private const val COOLDOWN_MILLIS = 15 * 60_000L
    }
}
