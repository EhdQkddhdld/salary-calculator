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

/** 가로 2~4칸, 세로 1칸 크기에 맞춰 정보를 더 보여 주는 위젯. */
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
            WidgetDataHelper.syncTickerAlarm(context, snap.active != null)
        }

        fun refreshAll(context: Context, snap: WidgetDisplaySnapshot) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(ComponentName(context, SlimBarWidgetProvider::class.java))
            for (id in ids) {
                updateWidget(context, mgr, id, snap)
            }
        }

        private const val MEDIUM_MIN_WIDTH_DP = 168f
        private const val WIDE_MIN_WIDTH_DP = 228f
        private const val WIDGET_HEIGHT_DP = 36f

        private enum class Width { SMALL, MEDIUM, WIDE }

        private fun widthFor(sizeDp: Float): Width = when {
            sizeDp >= WIDE_MIN_WIDTH_DP -> Width.WIDE
            sizeDp >= MEDIUM_MIN_WIDTH_DP -> Width.MEDIUM
            else -> Width.SMALL
        }

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            snap: WidgetDisplaySnapshot
        ) {
            val views = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                RemoteViews(
                    mapOf(
                        SizeF(104f, WIDGET_HEIGHT_DP) to buildViews(context, snap, Width.SMALL),
                        SizeF(MEDIUM_MIN_WIDTH_DP, WIDGET_HEIGHT_DP) to buildViews(context, snap, Width.MEDIUM),
                        SizeF(WIDE_MIN_WIDTH_DP, WIDGET_HEIGHT_DP) to buildViews(context, snap, Width.WIDE)
                    )
                )
            } else {
                val widthDp = appWidgetManager.getAppWidgetOptions(appWidgetId)
                    .getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
                buildViews(context, snap, widthFor(widthDp.toFloat()))
            }
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        private fun buildViews(
            context: Context,
            snap: WidgetDisplaySnapshot,
            width: Width
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_slim_bar)
            val showTimer = width != Width.SMALL
            val showTotal = width == Width.WIDE
            views.setOnClickPendingIntent(
                R.id.slim_body_area,
                WidgetDataHelper.openAppPendingIntent(context, 2230)
            )
            views.setOnClickPendingIntent(
                R.id.slim_action_button,
                WidgetDataHelper.toggleWorkPendingIntent(context, 2232)
            )
            views.setOnClickPendingIntent(
                R.id.slim_timer_area,
                WidgetDataHelper.refreshPendingIntent(context, 2231)
            )
            views.setViewVisibility(R.id.slim_timer_area, if (showTimer) View.VISIBLE else View.GONE)
            views.setViewVisibility(R.id.slim_sub, if (showTotal) View.VISIBLE else View.GONE)
            val todayAmount = "${WidgetDataHelper.wonFormat.format(snap.todayNetWon)}원"
            views.setTextViewText(R.id.slim_amount, todayAmount)
            views.setContentDescription(R.id.slim_amount, "오늘 세후 급여 $todayAmount")
            views.setTextViewText(R.id.slim_sub, "누적 ${WidgetDataHelper.wonFormat.format(snap.accruedNetPay)}원")

            val active = snap.active
            val live = snap.live
            if (active != null && live != null) {
                views.setTextViewText(R.id.slim_action_button, "퇴근")
                views.setInt(R.id.slim_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_out)
                if (live.isPendingStart) {
                    val recTime = Instant.ofEpochMilli(active.recognizedStartEpochMillis)
                        .atZone(ZoneId.systemDefault())
                        .format(WidgetDataHelper.timeFormat)
                    views.setViewVisibility(R.id.slim_chronometer, View.GONE)
                    views.setViewVisibility(R.id.slim_timer_idle, View.VISIBLE)
                    views.setTextViewText(R.id.slim_timer_idle, "$recTime 대기")
                } else {
                    val elapsedMs = (snap.nowMillis - active.recognizedStartEpochMillis).coerceAtLeast(0L)
                    views.setViewVisibility(R.id.slim_timer_idle, View.GONE)
                    views.setViewVisibility(R.id.slim_chronometer, View.VISIBLE)
                    views.setChronometer(
                        R.id.slim_chronometer, SystemClock.elapsedRealtime() - elapsedMs, null, showTimer
                    )
                }
            } else {
                views.setTextViewText(R.id.slim_action_button, "출근")
                views.setInt(R.id.slim_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_in)
                views.setChronometer(R.id.slim_chronometer, SystemClock.elapsedRealtime(), null, false)
                views.setViewVisibility(R.id.slim_chronometer, View.GONE)
                views.setViewVisibility(R.id.slim_timer_idle, View.VISIBLE)
                views.setTextViewText(R.id.slim_timer_idle, "근무 전")
            }
            return views
        }
    }
}
