package com.salarycalc.app.location

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import com.salarycalc.app.R
import com.salarycalc.app.widget.PayBarRenderer
import com.salarycalc.app.widget.WidgetDataHelper
import com.salarycalc.app.widget.WidgetDisplaySnapshot

/**
 * 근무 중 상시표시 알림창 (design v2.5 spec 8A: 4×1 한 가지, 접힘 · 펼침 같은 레이아웃)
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

        // spec 8A-2: 펼침 레이아웃 없음. 접힘 · 펼침 모두 같은 4×1 레이아웃 (방법 A).
        val compactView = buildBarViews(context, snap)
        val expandedView = buildBarViews(context, snap)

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

    /**
     * 보조 줄 전체가 이 글자 수를 넘으면 " · 이번 달 …원" 덩어리만 숨긴다 (spec 8A-2 "약 30자", 기기에서 기준값 확인).
     * 34 = spec 기준 문자열 "근무 중 · 00:00:00 · 이번 달 00,000,000원"의 길이. 시안 측정상 이 길이까지 360dp에서 잘리지 않았다.
     */
    private const val STATUS_LINE_MAX_CHARS = 34

    private fun buildBarViews(
        context: Context,
        snap: WidgetDisplaySnapshot
    ): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.notification_ongoing_bar)
        // 금액 영역 탭 = 새로고침 (앱 열기 아님). 알림 전체 setContentIntent(앱 열기)는 그대로 둔다.
        views.setOnClickPendingIntent(
            R.id.slim_body_area,
            WidgetDataHelper.refreshPendingIntent(context, 2241)
        )
        snap.active?.let { session ->
            views.setOnClickPendingIntent(
                R.id.slim_action_button,
                WidgetDataHelper.attendanceActionPendingIntent(context, 2242, session.rawStartEpochMillis)
            )
        }

        PayBarRenderer.bindAmount(views, snap, large = false)
        PayBarRenderer.bindStatus(views, snap)

        val started = snap.active != null && snap.live?.isPendingStart == false
        views.setTextViewText(R.id.slim_rate, PayBarRenderer.perSecRateText(snap))
        views.setViewVisibility(R.id.slim_rate, if (started) View.VISIBLE else View.GONE)

        // 아랫줄 뒤 덩어리: " · 이번 달 2,442,365원" (세전/세후 보기 설정을 따르는 정산 누적).
        val monthAmount = "${WidgetDataHelper.formatWon(PayBarRenderer.accruedWon(snap))}원"
        views.setTextViewText(R.id.slim_month_amount, monthAmount)
        val statusLabel = when {
            !started -> "출근 대기"
            snap.active?.isHoliday == true -> "휴일 근무 중"
            else -> "근무 중"
        }
        val lineChars = "$statusLabel · 00:00:00 · 이번 달 $monthAmount".length
        views.setViewVisibility(
            R.id.slim_month_group,
            if (lineChars <= STATUS_LINE_MAX_CHARS) View.VISIBLE else View.GONE
        )
        views.setContentDescription(R.id.slim_month_group, "이번 달 누적 $monthAmount")
        return views
    }
}
