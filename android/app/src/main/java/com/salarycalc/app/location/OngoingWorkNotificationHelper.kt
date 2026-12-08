package com.salarycalc.app.location

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import com.salarycalc.app.R
import com.salarycalc.app.widget.WidgetDataHelper
import com.salarycalc.app.widget.WidgetDisplaySnapshot
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/**
 * 근무 중 상시표시 알림창 (4×1 슬림 위젯과 동일한 디자인)
 * - 별도 무음 채널(IMPORTANCE_LOW) 사용, 출퇴근 알림 기록(AttendanceNotificationHistory)에는 쌓지 않음
 * - 근무 중일 때만 표시하고, 퇴근하거나 스위치를 끄면 즉시 제거
 */
object OngoingWorkNotificationHelper {

    private const val CHANNEL_ID = "salary_ongoing_work_status"
    const val NOTIF_ID_ONGOING = 2199

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "근무 중 상시표시 알림창",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "근무 중일 때 상단 알림창에 오늘 급여, 타이머, 누적 금액, 퇴근 버튼을 표시합니다."
                    setShowBadge(false)
                }
                nm.createNotificationChannel(channel)
            }
        }
    }

    fun isEnabledAndPermitted(context: Context): Boolean {
        val store = LocationConfigStore(context)
        return store.load().ongoingWorkNotification && store.hasNotificationPermission()
    }

    fun sync(context: Context, snap: WidgetDisplaySnapshot) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val active = snap.active
        val live = snap.live
        if (active == null || live == null || !isEnabledAndPermitted(context)) {
            nm.cancel(NOTIF_ID_ONGOING)
            return
        }

        ensureChannel(context)

        val compactView = buildBarViews(context, snap, R.layout.notification_ongoing_bar, showRate = false)
        val expandedView = buildBarViews(context, snap, R.layout.notification_ongoing_bar_big, showRate = true)

        val todayWon = if (snap.showAfterTax) snap.todayNetWon else snap.todayGrossWon
        val accruedWon = if (snap.showAfterTax) snap.accruedNetPay else snap.accruedGrossPay
        val todayStr = "${WidgetDataHelper.formatWon(todayWon)}원"
        val accruedStr = "${WidgetDataHelper.formatWon(accruedWon)}원"
        val statusLabel = if (active.isHoliday) "휴일 근무 중" else "근무 중"

        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle("$statusLabel · 오늘 $todayStr")
            .setContentText("누적 $accruedStr")
            .setCustomContentView(compactView)
            .setCustomBigContentView(expandedView)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(WidgetDataHelper.openAppPendingIntent(context, 2240))
            .build()

        try {
            nm.notify(NOTIF_ID_ONGOING, notif)
        } catch (_: SecurityException) {
            // 알림 권한이 런타임에 철회된 경우 안전하게 무시
        }
    }

    private fun buildBarViews(
        context: Context,
        snap: WidgetDisplaySnapshot,
        layoutRes: Int,
        showRate: Boolean
    ): RemoteViews {
        val views = RemoteViews(context.packageName, layoutRes)
        views.setOnClickPendingIntent(
            R.id.slim_body_area,
            WidgetDataHelper.openAppPendingIntent(context, 2240)
        )
        views.setOnClickPendingIntent(
            R.id.slim_refresh_btn,
            WidgetDataHelper.refreshPendingIntent(context, 2241)
        )
        snap.active?.let { session ->
            views.setOnClickPendingIntent(
                R.id.slim_action_button,
                WidgetDataHelper.attendanceActionPendingIntent(context, 2242, session.rawStartEpochMillis)
            )
        }

        val todayWon = if (snap.showAfterTax) snap.todayNetWon else snap.todayGrossWon
        val accruedWon = if (snap.showAfterTax) snap.accruedNetPay else snap.accruedGrossPay
        val modeLabel = if (snap.showAfterTax) "세후" else "세전"
        val today = "${WidgetDataHelper.formatWon(todayWon)}원"
        views.setTextViewText(R.id.slim_amount, today)
        views.setContentDescription(R.id.slim_amount, "오늘 $modeLabel 급여 $today")
        val accruedPrefix = if (snap.showAfterTax) "누적" else "세전 누적"
        views.setTextViewText(R.id.slim_sub, "$accruedPrefix ${WidgetDataHelper.formatWon(accruedWon)}원")
        views.setProgressBar(R.id.slim_tax_bar, 100, snap.netPct, false)
        views.setViewVisibility(
            R.id.slim_tax_bar,
            if (snap.todayGrossWon > 0L) View.VISIBLE else View.GONE
        )

        val active = snap.active
        val live = snap.live
        val started = active != null && live != null && !live.isPendingStart
        views.setTextViewText(
            R.id.slim_status_badge,
            if (!started) "대기" else if (active?.isHoliday == true) "휴일" else "근무"
        )
        val (badgeTextColor, badgeBgRes) = when {
            !started -> 0xFFFEF08A.toInt() to R.drawable.widget_badge_pending
            active?.isHoliday == true -> 0xFFF3E8FF.toInt() to R.drawable.widget_badge_holiday
            else -> 0xFFDCFCE7.toInt() to R.drawable.widget_badge_working
        }
        views.setTextColor(R.id.slim_status_badge, badgeTextColor)
        views.setInt(R.id.slim_status_badge, "setBackgroundResource", badgeBgRes)
        views.setTextViewText(R.id.slim_action_button, "퇴근")
        views.setInt(R.id.slim_action_button, "setBackgroundResource", R.drawable.notif_btn_clock_out)

        val elapsedBase = if (started && active != null) {
            SystemClock.elapsedRealtime() - (snap.nowMillis - active.recognizedStartEpochMillis).coerceAtLeast(0L)
        } else {
            SystemClock.elapsedRealtime()
        }
        val idleTimer = if (!started && active != null) {
            Instant.ofEpochMilli(active.recognizedStartEpochMillis)
                .atZone(ZoneId.systemDefault())
                .format(WidgetDataHelper.timeFormat)
        } else {
            "00:00:00"
        }

        views.setChronometer(R.id.slim_chronometer, elapsedBase, null, started)
        views.setTextViewText(R.id.slim_timer_idle, idleTimer)
        if (!started && active != null) {
            views.setContentDescription(R.id.slim_timer_idle, "$idleTimer 출근 대기")
        }
        views.setViewVisibility(R.id.slim_chronometer, if (started) View.VISIBLE else View.INVISIBLE)
        views.setViewVisibility(R.id.slim_timer_idle, if (started) View.INVISIBLE else View.VISIBLE)
        views.setTextViewText(
            R.id.slim_rate,
            String.format(Locale.KOREA, "+%.2f원/초", snap.perSecNetRate)
        )
        views.setViewVisibility(
            R.id.slim_rate,
            if (showRate && started) View.VISIBLE else View.GONE
        )
        return views
    }
}
