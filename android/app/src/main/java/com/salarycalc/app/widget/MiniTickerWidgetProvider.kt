package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.view.View
import android.widget.RemoteViews
import com.salarycalc.app.R

/**
 * 2×2 순수 미니 실시간 티커 위젯
 * - 실시간 1초 경과 타이머(Chronometer) + 오늘 세후 실수령액 + 세금 비율 게이지(초록/빨강)
 */
class MiniTickerWidgetProvider : AppWidgetProvider() {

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
            val ids = mgr.getAppWidgetIds(ComponentName(context, MiniTickerWidgetProvider::class.java))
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
            val views = RemoteViews(context.packageName, R.layout.widget_mini_ticker)
            WidgetDataHelper.bindMiniCommon(
                context = context,
                views = views,
                snap = snap,
                openReqCode = 2210,
                refreshReqCode = 2211
            )

            if (snap.todayGrossWon > 0L) {
                views.setViewVisibility(R.id.mini_tax_bar, View.VISIBLE)
                views.setProgressBar(R.id.mini_tax_bar, 100, snap.netPct, false)
                views.setTextViewText(
                    R.id.mini_tax_label,
                    "실수령 ${snap.netPct}% · 공제 ${snap.taxPct}%"
                )
            } else {
                views.setViewVisibility(R.id.mini_tax_bar, View.GONE)
                views.setTextViewText(
                    R.id.mini_tax_label,
                    "${snap.period.startDate.monthValue}/${snap.period.startDate.dayOfMonth}~${snap.period.endDate.monthValue}/${snap.period.endDate.dayOfMonth} 정산"
                )
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
