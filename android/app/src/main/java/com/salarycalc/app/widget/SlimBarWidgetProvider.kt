package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import android.widget.Toast
import com.salarycalc.app.R
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.location.LocationConfigStore
import com.salarycalc.app.location.LocationNotificationHelper

/** 홈 위젯: 4×1 · 2×2 · 4×2 (크기 조절 가능, design v2.5 spec 8). 근무 상태와 무관하게 숫자 슬롯을 유지한다. */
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

        /** 2칸 폭 · 2칸 높이 기준(dp). spec 8-1: 폭 <250 또는 높이 <110 → 4×1. */
        private const val WIDE_MIN_WIDTH_DP = 250f
        private const val TALL_MIN_HEIGHT_DP = 110f

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            snap: WidgetDisplaySnapshot
        ) {
            val views = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // 런처가 실제 크기에 맞는 가장 큰 항목을 고른다 (폭·높이 모두 그 이하인 것 중 최대).
                RemoteViews(
                    mapOf(
                        SizeF(110f, 40f) to buildViews(context, snap, R.layout.widget_slim_bar),
                        SizeF(WIDE_MIN_WIDTH_DP, 40f) to buildViews(context, snap, R.layout.widget_slim_bar),
                        SizeF(110f, TALL_MIN_HEIGHT_DP) to buildViews(context, snap, R.layout.widget_slim_bar_compact),
                        SizeF(WIDE_MIN_WIDTH_DP, TALL_MIN_HEIGHT_DP) to buildViews(context, snap, R.layout.widget_slim_bar_wide)
                    )
                )
            } else {
                val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
                val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
                val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
                buildViews(context, snap, layoutFor(width.toFloat(), height.toFloat()))
            }
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        /** spec 8-1 레이아웃 선택 기준 (API 30 이하). */
        internal fun layoutFor(widthDp: Float, heightDp: Float): Int = when {
            heightDp < TALL_MIN_HEIGHT_DP -> R.layout.widget_slim_bar
            widthDp >= WIDE_MIN_WIDTH_DP -> R.layout.widget_slim_bar_wide
            widthDp >= 110f -> R.layout.widget_slim_bar_compact
            else -> R.layout.widget_slim_bar
        }

        private fun buildViews(
            context: Context,
            snap: WidgetDisplaySnapshot,
            layout: Int
        ): RemoteViews {
            val views = RemoteViews(context.packageName, layout)
            // spec 8-3 · 8-3-1: 위젯은 앱을 열지 않는다. 금액 영역 탭 = 새로고침, 버튼 탭 = 출근/퇴근. 그 밖은 클릭 없음.
            views.setOnClickPendingIntent(
                R.id.slim_body_area,
                WidgetDataHelper.refreshPendingIntent(context, 2231)
            )
            val attendance = WidgetDataHelper.attendanceActionPendingIntent(
                context, 2232, snap.active?.rawStartEpochMillis
            )
            views.setOnClickPendingIntent(R.id.slim_action_button, attendance)
            views.setOnClickPendingIntent(R.id.slim_clock_in_button, attendance)

            val working = snap.active != null
            // 퇴근 = 고정 빨강, 출근 = 포인트색. 글자색이 달라 버튼 뷰를 둘 두고 보이기만 바꾼다.
            views.setViewVisibility(R.id.slim_action_button, if (working) View.VISIBLE else View.GONE)
            views.setViewVisibility(R.id.slim_clock_in_button, if (working) View.GONE else View.VISIBLE)

            PayBarRenderer.bindAmount(views, snap, large = layout == R.layout.widget_slim_bar_wide)
            PayBarRenderer.bindStatus(views, snap)
            return views
        }
    }
}
