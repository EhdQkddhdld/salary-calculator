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
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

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
            ACTION_TOGGLE_WORK -> {
                val repo = SalaryRepository(context)
                if (repo.loadActiveSession() == null) {
                    repo.clockIn()
                } else if (repo.clockOut() == null) {
                    Toast.makeText(context, "인정 출근 시각이 지나야 퇴근할 수 있어요.", Toast.LENGTH_SHORT).show()
                    return
                }
                refreshAllWidgets(context)
                val notifyIntent = Intent(ACTION_STATE_CHANGED).apply {
                    setPackage(context.packageName)
                }
                context.sendBroadcast(notifyIntent)
            }
            ACTION_REFRESH_WIDGET -> {
                refreshAllWidgets(context)
            }
        }
    }

    companion object {
        const val ACTION_TOGGLE_WORK = "com.salarycalc.app.ACTION_TOGGLE_WORK"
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

        /** 이 폭(dp) 이상이면 큰 레이아웃, 미만이면 컴팩트 레이아웃 */
        private const val WIDE_MIN_WIDTH_DP = 440f

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            snap: WidgetDisplaySnapshot
        ) {
            val views = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                RemoteViews(
                    mapOf(
                        SizeF(200f, 40f) to buildViews(context, snap, compact = true),
                        SizeF(WIDE_MIN_WIDTH_DP, 40f) to buildViews(context, snap, compact = false)
                    )
                )
            } else {
                val width = appWidgetManager.getAppWidgetOptions(appWidgetId)
                    .getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
                buildViews(context, snap, compact = width < WIDE_MIN_WIDTH_DP)
            }
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        private fun buildViews(
            context: Context,
            snap: WidgetDisplaySnapshot,
            compact: Boolean
        ): RemoteViews {
            val views = RemoteViews(
                context.packageName,
                if (compact) R.layout.widget_slim_bar_compact else R.layout.widget_slim_bar
            )
            views.setOnClickPendingIntent(
                R.id.slim_body_area,
                WidgetDataHelper.openAppPendingIntent(context, 2230)
            )
            views.setOnClickPendingIntent(
                R.id.slim_refresh_btn,
                WidgetDataHelper.refreshPendingIntent(context, 2231)
            )
            views.setOnClickPendingIntent(
                R.id.slim_action_button,
                WidgetDataHelper.toggleWorkPendingIntent(context, 2232)
            )

            val today = "${WidgetDataHelper.wonFormat.format(snap.todayNetWon)}원"
            views.setTextViewText(R.id.slim_amount, today)
            views.setContentDescription(R.id.slim_amount, "오늘 세후 급여 $today")
            views.setTextViewText(R.id.slim_sub, "누적 ${WidgetDataHelper.wonFormat.format(snap.accruedNetPay)}원")
            views.setProgressBar(R.id.slim_tax_bar, 100, snap.netPct, false)
            views.setViewVisibility(
                R.id.slim_tax_bar, if (snap.todayGrossWon > 0L) View.VISIBLE else View.INVISIBLE
            )

            val active = snap.active
            val live = snap.live
            val working = active != null && live != null
            val started = working && live?.isPendingStart == false
            views.setTextViewText(R.id.slim_status_badge, if (working) {
                if (active?.isHoliday == true) "휴일" else "근무"
            } else "퇴근")
            views.setInt(
                R.id.slim_status_badge, "setBackgroundResource",
                if (working) R.drawable.widget_badge_working else R.drawable.widget_badge_idle
            )
            views.setTextViewText(R.id.slim_action_button, if (working) "퇴근" else "출근")
            views.setInt(
                R.id.slim_action_button, "setBackgroundResource",
                if (working) R.drawable.widget_btn_clock_out else R.drawable.widget_btn_clock_in
            )

            val elapsedBase = if (started && active != null) {
                SystemClock.elapsedRealtime() - (snap.nowMillis - active.recognizedStartEpochMillis).coerceAtLeast(0L)
            } else {
                SystemClock.elapsedRealtime()
            }
            val idleTimer = if (working && !started && active != null) {
                Instant.ofEpochMilli(active.recognizedStartEpochMillis).atZone(ZoneId.systemDefault())
                    .format(WidgetDataHelper.timeFormat) + " 대기"
            } else "00:00:00"

            views.setChronometer(R.id.slim_chronometer, elapsedBase, null, started)
            views.setTextViewText(R.id.slim_timer_idle, idleTimer)
            views.setViewVisibility(R.id.slim_chronometer, if (started) View.VISIBLE else View.INVISIBLE)
            views.setViewVisibility(R.id.slim_timer_idle, if (started) View.INVISIBLE else View.VISIBLE)
            views.setTextViewText(R.id.slim_rate, String.format(Locale.KOREA, "+%.2f원/초", snap.perSecNetRate))
            // Keep the measured slot even if no live rate is shown after clock-out.
            views.setViewVisibility(R.id.slim_rate, if (compact) View.GONE else if (started) View.VISIBLE else View.INVISIBLE)
            return views
        }
    }
}
