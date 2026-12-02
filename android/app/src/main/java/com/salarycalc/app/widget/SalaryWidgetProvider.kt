package com.salarycalc.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.salarycalc.app.MainActivity
import com.salarycalc.app.R
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.domain.SalaryCalculator
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

class SalaryWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_TOGGLE_WORK -> {
                val repo = SalaryRepository(context)
                if (repo.loadActiveSession() == null) {
                    repo.clockIn()
                } else {
                    repo.clockOut()
                }
                refreshAllWidgets(context)
                // 실행 중인 WebView(MainActivity)에 즉시 상태 변경 통지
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

        private val wonFormat: NumberFormat = NumberFormat.getNumberInstance(Locale.KOREA)
        private val timeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

        fun refreshAllWidgets(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, SalaryWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            ids.forEach { id -> updateWidget(context, manager, id) }
        }

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val repo = SalaryRepository(context)
            val settings = repo.loadSettings()
            val records = repo.loadRecords()
            val adjustments = repo.loadAdjustments()
            val active = repo.loadActiveSession()
            val today = LocalDate.now()
            val period = SalaryCalculator.getBillingPeriod(today, settings.periodStartDay)

            val monthly = SalaryCalculator.calculatePeriodSummary(
                records = records,
                period = period,
                settings = settings,
                activeStartMillis = active?.recognizedStartEpochMillis,
                activeIsHoliday = active?.isHoliday ?: false,
                adjustments = adjustments
            )
            val daily = SalaryCalculator.calculateDailySummary(
                date = today,
                records = records,
                settings = settings,
                activeStartMillis = active?.recognizedStartEpochMillis,
                activeIsHoliday = active?.isHoliday ?: false
            )
            val weekly = SalaryCalculator.calculateWeeklySummary(
                referenceDate = today,
                records = records,
                settings = settings,
                activeStartMillis = active?.recognizedStartEpochMillis,
                activeIsHoliday = active?.isHoliday ?: false
            )

            val views = RemoteViews(context.packageName, R.layout.widget_salary)

            val openAppIntent = Intent(context, MainActivity::class.java)
            val openAppPending = PendingIntent.getActivity(
                context,
                0,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_info_area, openAppPending)

            val toggleIntent = Intent(context, SalaryWidgetProvider::class.java).apply {
                action = ACTION_TOGGLE_WORK
            }
            val togglePending = PendingIntent.getBroadcast(
                context,
                1,
                toggleIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_action_button, togglePending)

            views.setTextViewText(R.id.widget_net_pay, "월 ${wonFormat.format(monthly.netPay)}원")
            views.setTextViewText(
                R.id.widget_sub_info,
                "일 ${wonFormat.format(daily.totalDailyPay)}원 · 주 ${wonFormat.format(weekly.totalWeeklyPay)}원"
            )

            if (active != null) {
                val recStr = Instant.ofEpochMilli(active.recognizedStartEpochMillis)
                    .atZone(ZoneId.systemDefault())
                    .format(timeFormat)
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
