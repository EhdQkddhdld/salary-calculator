package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import com.salarycalc.app.R
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/**
 * 4×1 가로 슬림 티커 바 위젯
 * - 세로 1칸 컴팩트 바에 1초 실시간 타이머 + 오늘 세후 금액 + 초록/빨강 세금 게이지 + 출근/퇴근 버튼 탑재
 * - 배치: [↻ + 상태/타이머] [금액 + 초당 금액 / 긴 게이지 + 누적] [출근·퇴근]
 * - Android 12+ 에서는 위젯 폭에 따라 넓은/컴팩트 레이아웃 자동 전환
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
                buildViews(context, snap, compact = false)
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
                    views.setViewVisibility(R.id.slim_rate, View.GONE)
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
                    // 초당 금액은 금액 옆, 누적은 게이지 옆 (누적에는 오늘 실시간 금액 포함 → 함께 상승)
                    views.setTextViewText(
                        R.id.slim_rate,
                        String.format(Locale.KOREA, "+%.2f원/초", snap.perSecNetRate)
                    )
                    views.setViewVisibility(R.id.slim_rate, if (compact) View.GONE else View.VISIBLE)
                    views.setTextViewText(
                        R.id.slim_sub,
                        "누적 ${WidgetDataHelper.wonFormat.format(snap.accruedNetPay)}원"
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
                views.setTextViewText(R.id.slim_timer_idle, "00:00:00")
                views.setViewVisibility(R.id.slim_rate, View.GONE)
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

            return views
        }
    }
}
