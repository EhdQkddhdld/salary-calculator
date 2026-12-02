package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import com.salarycalc.app.R

/**
 * 2×2 미니 티커 + 하단 원터치 출근/퇴근 버튼 위젯
 */
class MiniActionWidgetProvider : AppWidgetProvider() {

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
            val ids = mgr.getAppWidgetIds(ComponentName(context, MiniActionWidgetProvider::class.java))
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
            val views = RemoteViews(context.packageName, R.layout.widget_mini_action)
            WidgetDataHelper.bindMiniCommon(
                context = context,
                views = views,
                snap = snap,
                openReqCode = 2220,
                refreshReqCode = 2221
            )
            views.setOnClickPendingIntent(
                R.id.mini_action_button,
                WidgetDataHelper.toggleWorkPendingIntent(context, 2222)
            )

            if (snap.active != null) {
                views.setTextViewText(R.id.mini_action_button, "퇴근하기")
                views.setInt(R.id.mini_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_out)
            } else {
                views.setTextViewText(R.id.mini_action_button, "출근하기")
                views.setInt(R.id.mini_action_button, "setBackgroundResource", R.drawable.widget_btn_clock_in)
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
