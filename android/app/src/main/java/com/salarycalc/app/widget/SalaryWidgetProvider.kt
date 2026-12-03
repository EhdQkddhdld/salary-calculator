package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.Toast
import com.salarycalc.app.R
import com.salarycalc.app.data.SalaryRepository
import java.time.Instant
import java.time.ZoneId

class SalaryWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val snap = WidgetDataHelper.computeSnapshot(context)
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId, snap)
        }
        WidgetDataHelper.syncTickerAlarm(context, snap.active != null)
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
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, SalaryWidgetProvider::class.java))
            for (id in ids) {
                updateWidget(context, manager, id, snap)
            }
            MiniTickerWidgetProvider.refreshAll(context, snap)
            MiniActionWidgetProvider.refreshAll(context, snap)
            SlimBarWidgetProvider.refreshAll(context, snap)
            WidgetDataHelper.syncTickerAlarm(context, snap.active != null)
        }

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            snap: WidgetDisplaySnapshot
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_salary)
            views.setOnClickPendingIntent(
                R.id.widget_info_area,
                WidgetDataHelper.openAppPendingIntent(context, 0)
            )
            views.setOnClickPendingIntent(
                R.id.widget_action_button,
                WidgetDataHelper.toggleWorkPendingIntent(context, 1)
            )

            views.setTextViewText(
                R.id.widget_net_pay,
                "누적 ${WidgetDataHelper.wonFormat.format(snap.accruedNetPay)}원"
            )
            views.setTextViewText(
                R.id.widget_sub_info,
                "오늘 세후 ${WidgetDataHelper.wonFormat.format(snap.todayNetWon)}원 · ${snap.period.startDate.monthValue}/${snap.period.startDate.dayOfMonth}~${snap.period.endDate.monthValue}/${snap.period.endDate.dayOfMonth}"
            )

            val active = snap.active
            if (active != null) {
                val recStr = Instant.ofEpochMilli(active.recognizedStartEpochMillis)
                    .atZone(ZoneId.systemDefault())
                    .format(WidgetDataHelper.timeFormat)
                val holidayTag = if (active.isHoliday) " 휴일" else ""
                views.setTextViewText(R.id.widget_status_badge, "근무중 ${recStr}~$holidayTag")
                views.setInt(R.id.widget_status_badge, "setBackgroundResource", R.drawable.widget_badge_working)
                views.setTextViewText(R.id.widget_action_button, "퇴근하기")
                views.setInt(R.id.widget_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_out)
            } else {
                views.setTextViewText(R.id.widget_status_badge, "퇴근 상태")
                views.setInt(R.id.widget_status_badge, "setBackgroundResource", R.drawable.widget_badge_idle)
                views.setTextViewText(R.id.widget_action_button, "출근하기")
                views.setInt(R.id.widget_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_in)
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
