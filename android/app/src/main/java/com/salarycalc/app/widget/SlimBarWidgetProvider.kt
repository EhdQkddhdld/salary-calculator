package com.salarycalc.app.widget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.location.LocationConfigStore
import com.salarycalc.app.location.LocationNotificationHelper
import com.salarycalc.app.location.OngoingWorkNotificationHelper
import com.salarycalc.app.location.OngoingWorkTickerService

/**
 * 상시표시 알림창 및 출퇴근 상태 동기화 브로드캐스트 리시버.
 * v2.7.1에서 홈 화면 위젯 기능은 제거되고, 상시알림·위치 연동 동기화 역할만 유지한다.
 */
class SlimBarWidgetProvider : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_CLOCK_IN, ACTION_CLOCK_OUT -> {
                val repo = SalaryRepository(context)
                val changed = if (intent.action == ACTION_CLOCK_IN) {
                    repo.clockInIfIdle() != null
                } else {
                    val expectedStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                    val record = if (expectedStart > 0) repo.clockOut(expectedStartMillis = expectedStart) else null
                    if (record != null) {
                        LocationNotificationHelper.activeClockOutPrompt(context)?.let { event ->
                            if (event.sessionStartMillis == expectedStart) {
                                LocationConfigStore(context).consumeClockOutPrompt(event)
                                LocationNotificationHelper.cancelActiveClockOutPrompt(context, event)
                            }
                        }
                        LocationNotificationHelper.clockOutBeforeStartWarning(
                            context, record.recognizedStartEpochMillis, record.endEpochMillis
                        )?.let { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                    }
                    record != null
                }
                refreshAllWidgets(context)
                if (changed) {
                    val notifyIntent = Intent(ACTION_STATE_CHANGED).apply {
                        setPackage(context.packageName)
                    }
                    context.sendBroadcast(notifyIntent)
                }
            }
            ACTION_TOGGLE_WORK,
            ACTION_REFRESH_WIDGET,
            Intent.ACTION_DATE_CHANGED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED -> {
                refreshAllWidgets(context)
            }
        }
    }

    companion object {
        private const val ACTION_TOGGLE_WORK = "com.salarycalc.app.ACTION_TOGGLE_WORK"
        internal const val ACTION_CLOCK_IN = "com.salarycalc.app.ACTION_WIDGET_CLOCK_IN"
        internal const val ACTION_CLOCK_OUT = "com.salarycalc.app.ACTION_WIDGET_CLOCK_OUT"
        internal const val EXTRA_SESSION_START_MILLIS = "rendered_session_start_millis"
        const val ACTION_REFRESH_WIDGET = "com.salarycalc.app.ACTION_REFRESH_WIDGET"
        const val ACTION_STATE_CHANGED = "com.salarycalc.app.ACTION_STATE_CHANGED"

        /** 상시표시 알림창 및 1분 주기 갱신 알람을 현재 근무 상태로 동기화한다. */
        fun refreshAllWidgets(context: Context) {
            val snap = WidgetDataHelper.computeSnapshot(context)
            OngoingWorkNotificationHelper.sync(context, snap)
            OngoingWorkTickerService.sync(context, snap)
            WidgetDataHelper.syncTickerAlarm(
                context,
                snap.active != null,
                snap.active?.rawStartEpochMillis,
                snap.active?.recognizedStartEpochMillis
            )
        }
    }
}
