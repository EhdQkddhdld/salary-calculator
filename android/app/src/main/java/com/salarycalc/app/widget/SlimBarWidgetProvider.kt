package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import android.widget.Toast
import com.salarycalc.app.R
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.location.LocationConfigStore
import com.salarycalc.app.location.LocationNotificationHelper
import java.time.Instant
import java.time.ZoneId

/** 가로 4칸, 세로 1칸 고정 슬림 바. 근무 상태와 무관하게 숫자 슬롯을 유지한다. */
class SlimBarWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val snap = WidgetDataHelper.computeSnapshot(context)
        for (id in appWidgetIds) {
            updateWidget(context, appWidgetManager, id, snap)
        }
        WidgetDataHelper.syncTickerAlarm(context, snap.active != null)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        updateWidget(context, appWidgetManager, appWidgetId, WidgetDataHelper.computeSnapshot(context))
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        refreshAllWidgets(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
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
            // Old widgets/notifications do not carry a rendered action or session. A legacy
            // click can refresh the controls after upgrading, but may not change attendance.
            ACTION_TOGGLE_WORK -> refreshAllWidgets(context)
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

        fun refreshAllWidgets(context: Context) {
            val snap = WidgetDataHelper.computeSnapshot(context)
            refreshAll(context, snap)
            com.salarycalc.app.location.OngoingWorkNotificationHelper.sync(context, snap)
            WidgetDataHelper.syncTickerAlarm(context, snap.active != null)
        }

        fun refreshAll(context: Context, snap: WidgetDisplaySnapshot) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(ComponentName(context, SlimBarWidgetProvider::class.java))
            for (id in ids) {
                updateWidget(context, mgr, id, snap)
            }
        }

        /** 표준 알림형 캡슐 레이아웃 최소 폭(dp). */
        private const val NORMAL_STYLE_MIN_WIDTH_DP = 318f

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            snap: WidgetDisplaySnapshot
        ) {
            val views = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                RemoteViews(
                    mapOf(
                        SizeF(200f, 40f) to buildViews(context, snap, R.layout.widget_slim_bar_compact),
                        SizeF(NORMAL_STYLE_MIN_WIDTH_DP, 40f) to buildViews(context, snap, R.layout.widget_slim_bar),
                        SizeF(440f, 60f) to buildViews(context, snap, R.layout.widget_slim_bar_wide)
                    )
                )
            } else {
                val width = appWidgetManager.getAppWidgetOptions(appWidgetId)
                    .getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
                val height = appWidgetManager.getAppWidgetOptions(appWidgetId)
                    .getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
                val layout = when {
                    width >= 440 && height >= 60 -> R.layout.widget_slim_bar_wide
                    width >= NORMAL_STYLE_MIN_WIDTH_DP -> R.layout.widget_slim_bar
                    else -> R.layout.widget_slim_bar_compact
                }
                buildViews(context, snap, layout)
            }
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        private fun buildViews(
            context: Context,
            snap: WidgetDisplaySnapshot,
            layout: Int
        ): RemoteViews {
            val views = RemoteViews(
                context.packageName,
                layout
            )
            val openAppIntent = WidgetDataHelper.openAppPendingIntent(context, 2230)
            views.setOnClickPendingIntent(R.id.slim_body_area, openAppIntent)
            views.setOnClickPendingIntent(R.id.slim_timer_area, openAppIntent)
            views.setOnClickPendingIntent(
                R.id.slim_refresh_btn,
                WidgetDataHelper.refreshPendingIntent(context, 2231)
            )
            views.setContentDescription(R.id.slim_refresh_btn, context.getString(R.string.widget_refresh_label))
            views.setOnClickPendingIntent(
                R.id.slim_action_button,
                WidgetDataHelper.attendanceActionPendingIntent(context, 2232, snap.active?.rawStartEpochMillis)
            )

            val todayWon = if (snap.showAfterTax) snap.todayNetWon else snap.todayGrossWon
            val accruedWon = if (snap.showAfterTax) snap.accruedNetPay else snap.accruedGrossPay
            val modeLabel = if (snap.showAfterTax) "세후" else "세전"
            val today = "${WidgetDataHelper.formatWon(todayWon)}원"
            views.setTextViewText(R.id.slim_amount, today)
            views.setContentDescription(R.id.slim_amount, "오늘 $modeLabel 급여 $today")
            val accruedPrefix = if (snap.showAfterTax) "누적" else "세전 누적"
            val accrued = "$accruedPrefix ${WidgetDataHelper.formatWon(accruedWon)}원"
            views.setTextViewText(R.id.slim_sub, accrued)
            views.setContentDescription(R.id.slim_sub, accrued)
            views.setProgressBar(R.id.slim_tax_bar, 100, snap.netPct, false)
            views.setViewVisibility(
                R.id.slim_tax_bar, if (snap.todayGrossWon > 0L) View.VISIBLE else View.INVISIBLE
            )

            val active = snap.active
            val live = snap.live
            val working = active != null
            val started = working && live?.isPendingStart == false
            val status = when {
                !working -> "퇴근"
                !started -> "출근 대기"
                active?.isHoliday == true -> "휴일 근무"
                else -> "근무 중"
            }
            val badge = when {
                !working -> "퇴근"
                !started -> "대기"
                active?.isHoliday == true -> "휴일"
                else -> "근무"
            }
            views.setTextViewText(R.id.slim_status_badge, badge)
            views.setContentDescription(R.id.slim_status_badge, status)
            val (badgeTextColor, badgeBgRes) = when {
                !working -> 0xFFE2E8F0.toInt() to R.drawable.widget_badge_idle
                !started -> 0xFFFEF08A.toInt() to R.drawable.widget_badge_pending
                active?.isHoliday == true -> 0xFFF3E8FF.toInt() to R.drawable.widget_badge_holiday
                else -> 0xFFDCFCE7.toInt() to R.drawable.widget_badge_working
            }
            views.setTextColor(R.id.slim_status_badge, badgeTextColor)
            views.setInt(R.id.slim_status_badge, "setBackgroundResource", badgeBgRes)
            views.setTextViewText(R.id.slim_action_button, if (working) "퇴근" else "출근")
            views.setInt(
                R.id.slim_action_button, "setBackgroundResource",
                if (working) R.drawable.notif_btn_clock_out else R.drawable.widget_btn_clock_in
            )

            val elapsedBase = if (started && active != null) {
                SystemClock.elapsedRealtime() - (snap.nowMillis - active.recognizedStartEpochMillis).coerceAtLeast(0L)
            } else {
                SystemClock.elapsedRealtime()
            }
            val idleTimer = if (working && !started && active != null) {
                Instant.ofEpochMilli(active.recognizedStartEpochMillis).atZone(ZoneId.systemDefault())
                    .format(WidgetDataHelper.timeFormat)
            } else "00:00:00"

            views.setChronometer(R.id.slim_chronometer, elapsedBase, null, started)
            views.setTextViewText(R.id.slim_timer_idle, idleTimer)
            if (working && !started) {
                views.setContentDescription(R.id.slim_timer_idle, "$idleTimer 출근 대기")
            }
            views.setViewVisibility(R.id.slim_chronometer, if (started) View.VISIBLE else View.INVISIBLE)
            views.setViewVisibility(R.id.slim_timer_idle, if (started) View.INVISIBLE else View.VISIBLE)
            return views
        }
    }
}
