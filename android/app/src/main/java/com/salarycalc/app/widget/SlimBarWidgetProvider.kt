package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import com.salarycalc.app.R
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/**
 * 4×1 가로 슬림 티커 바 위젯
 * - 세로 1칸 컴팩트 바에 1초 실시간 타이머 + 오늘 세후 금액 + 초록/빨강 세금 게이지 + 출근/퇴근 버튼 탑재
 */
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

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        WidgetDataHelper.syncTickerAlarm(context, false)
    }

    companion object {
        fun refreshAll(context: Context, snap: WidgetDisplaySnapshot) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(ComponentName(context, SlimBarWidgetProvider::class.java))
            for (id in ids) {
                updateWidget(context, mgr, id, snap)
            }
        }

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            snap: WidgetDisplaySnapshot
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_slim_bar)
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

            views.setTextViewText(
                R.id.slim_amount,
                "${WidgetDataHelper.wonFormat.format(snap.todayNetWon)}원"
            )

            val active = snap.active
            val live = snap.live
            if (active != null && live != null) {
                views.setTextViewText(R.id.slim_status_badge, if (active.isHoliday) "휴일" else "근무")
                views.setInt(R.id.slim_status_badge, "setBackgroundResource", R.drawable.widget_badge_working)
                views.setTextViewText(R.id.slim_action_button, "퇴근")
                views.setInt(R.id.slim_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_out)

                if (live.isPendingStart) {
                    val recStr = Instant.ofEpochMilli(active.recognizedStartEpochMillis)
                        .atZone(ZoneId.systemDefault())
                        .format(WidgetDataHelper.timeFormat)
                    views.setViewVisibility(R.id.slim_chronometer, View.GONE)
                    views.setViewVisibility(R.id.slim_timer_idle, View.VISIBLE)
                    views.setTextViewText(R.id.slim_timer_idle, "$recStr 대기")
                    views.setTextViewText(
                        R.id.slim_sub,
                        "누적 ${WidgetDataHelper.wonFormat.format(snap.accruedNetPay)}원"
                    )
                } else {
                    val elapsedMs = (snap.nowMillis - active.recognizedStartEpochMillis).coerceAtLeast(0L)
                    val baseElapsed = SystemClock.elapsedRealtime() - elapsedMs
                    views.setViewVisibility(R.id.slim_timer_idle, View.GONE)
                    views.setViewVisibility(R.id.slim_chronometer, View.VISIBLE)
                    views.setChronometer(R.id.slim_chronometer, baseElapsed, null, true)
                    views.setTextViewText(
                        R.id.slim_sub,
                        String.format(Locale.KOREA, "+%.2f원/초 세후", snap.perSecNetRate)
                    )
                }
            } else {
                views.setTextViewText(R.id.slim_status_badge, "퇴근")
                views.setInt(R.id.slim_status_badge, "setBackgroundResource", R.drawable.widget_badge_idle)
                views.setTextViewText(R.id.slim_action_button, "출근")
                views.setInt(R.id.slim_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_in)

                views.setChronometer(R.id.slim_chronometer, SystemClock.elapsedRealtime(), null, false)
                views.setViewVisibility(R.id.slim_chronometer, View.GONE)
                views.setViewVisibility(R.id.slim_timer_idle, View.VISIBLE)
                views.setTextViewText(R.id.slim_timer_idle, "오늘 세후")
                views.setTextViewText(
                    R.id.slim_sub,
                    "누적 ${WidgetDataHelper.wonFormat.format(snap.accruedNetPay)}원"
                )
            }

            if (snap.todayGrossWon > 0L) {
                views.setViewVisibility(R.id.slim_tax_bar, View.VISIBLE)
                views.setProgressBar(R.id.slim_tax_bar, 100, snap.netPct, false)
            } else {
                views.setViewVisibility(R.id.slim_tax_bar, View.GONE)
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
