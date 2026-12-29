package com.salarycalc.app.location

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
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
                    description = "근무 중일 때 상단 알림창에 오늘 급여, 타이머, 누적 금액을 표시합니다."
                    setShowBadge(false)
                }
                nm.createNotificationChannel(channel)
            }
        }
    }

    private val syncLock = Any()

    fun isEnabledAndPermitted(context: Context): Boolean {
        val store = LocationConfigStore(context)
        if (!store.load().ongoingWorkNotification || !store.hasNotificationPermission()) return false
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
        if (!nm.areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = nm.getNotificationChannel(CHANNEL_ID)
            if (ch != null && ch.importance == NotificationManager.IMPORTANCE_NONE) return false
        }
        return true
    }

    fun cancel(context: Context) = synchronized(syncLock) {
        OngoingWorkTickerService.stop(context)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return@synchronized
        nm.cancel(NOTIF_ID_ONGOING)
    }

    internal fun isSuppressedByExitPrompt(context: Context, sessionStartMillis: Long?): Boolean {
        if (sessionStartMillis == null) return false
        return LocationNotificationHelper.activeClockOutPrompt(context)?.sessionStartMillis == sessionStartMillis
    }

    fun syncFromCurrentState(context: Context) = synchronized(syncLock) {
        val snap = WidgetDataHelper.computeSnapshot(context)
        val suppressed = isSuppressedByExitPrompt(context, snap.active?.rawStartEpochMillis)
        val repost = !suppressed && shouldRepostAfterDismiss(
            hasActiveShift = snap.active != null,
            hasLive = snap.live != null,
            enabledAndPermitted = isEnabledAndPermitted(context)
        )
        if (repost) {
            sync(context, snap)
            OngoingWorkTickerService.sync(context, snap)
            WidgetDataHelper.syncTickerAlarm(
                context,
                true,
                snap.active?.rawStartEpochMillis,
                snap.active?.recognizedStartEpochMillis
            )
        } else {
            if (suppressed) {
                cancel(context)
            } else {
                OngoingWorkTickerService.stop(context)
            }
            WidgetDataHelper.syncTickerAlarm(context, false, null)
        }
    }

    const val ACTION_ONGOING_DISMISSED = "com.salarycalc.app.ACTION_ONGOING_NOTIFICATION_DISMISSED"
    private const val REQ_DISMISSED = 2243

    private fun dismissedPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, OngoingNotificationDismissReceiver::class.java).apply {
            action = ACTION_ONGOING_DISMISSED
        }
        return PendingIntent.getBroadcast(
            context,
            REQ_DISMISSED,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /**
     * 사용자가 상시알림을 지웠을 때(모두 지우기 · 밀어서 지우기) 다시 띄울지.
     * sync가 알림을 띄우는 조건(근무 세션 있음 · live 있음 · 스위치 켜짐 + 알림 권한)과 똑같다.
     * 퇴근 · 취소로 세션이 없으면 false → 다시 띄우지 않는다.
     */
    fun shouldRepostAfterDismiss(
        hasActiveShift: Boolean,
        hasLive: Boolean,
        enabledAndPermitted: Boolean
    ): Boolean = hasActiveShift && hasLive && enabledAndPermitted

    internal fun buildMinimalStopNotification(context: Context): Notification {
        ensureChannel(context)
        return NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle("근무 상태 동기화 중")
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    fun buildNotification(context: Context, snap: WidgetDisplaySnapshot): Notification? {
        val active = snap.active ?: return null
        snap.live ?: return null
        if (!isEnabledAndPermitted(context) || isSuppressedByExitPrompt(context, active.rawStartEpochMillis)) {
            return null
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
            // 모두 지우기 대응 (t23u, Galaxy Z Fold8 / One UI · Android 16):
            // 지워졌을 때 다시 띄울 리시버. 퇴근 등으로 sync가 취소한 경우에는 deleteIntent가 오지 않는다.
            .setDeleteIntent(dismissedPendingIntent(context))
            .build()

        // setOngoing(true)는 FLAG_ONGOING_EVENT만 켠다. 모두 지우기에서도 남도록 FLAG_NO_CLEAR를 함께 켠다
        // (둘 다 유지). One UI가 그래도 지우면 위의 deleteIntent 리시버가 근무 중일 때만 다시 띄운다.
        notif.flags = notif.flags or Notification.FLAG_ONGOING_EVENT or Notification.FLAG_NO_CLEAR
        return notif
    }

    fun sync(context: Context, snap: WidgetDisplaySnapshot) = synchronized(syncLock) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return@synchronized
        val notif = buildNotification(context, snap)
        if (notif == null) {
            OngoingWorkTickerService.stop(context)
            nm.cancel(NOTIF_ID_ONGOING)
            return@synchronized
        }

        try {
            nm.notify(NOTIF_ID_ONGOING, notif)
        } catch (_: SecurityException) {
            // 알림 권한이 런타임에 철회된 경우 안전하게 무시
        }
    }

    /**
     * 보조 줄 전체가 이 글자 수를 넘으면 " · 이번 달 …원" 덩어리만 숨긴다.
     * t21u 퇴근 버튼 제거 뒤 아랫줄 폭: 잠금화면 실기 캡처(퇴근 버튼 80dp = 209px → 2.61px/dp)에서
     * 본문 왼쪽 326~328px, 퇴근 버튼 783~992px. 버튼이 있을 때 폭 (783-328)/2.61 ≈ 174dp,
     * 버튼을 빼면 (992-328)/2.61 ≈ 254dp (버튼 80dp만큼 늘어남).
     * 가장 긴 아랫줄 "출근 대기 · 08:30 · 이번 달 123,456,789원" 33자 ≈ 228dp,
     * 근무 중 최악 "00:00:00 · 이번 달 123,456,789원" 28자 ≈ 185dp → 둘 다 254dp 안에 들어간다
     * (시스템 글자 크기 약 1.1배까지). 그래서 33.
     */
    private const val STATUS_LINE_MAX_CHARS = 33

    internal fun shouldHideStatusLabel(
        startedForLine: Boolean,
        isHoliday: Boolean,
        isOnBreak: Boolean
    ): Boolean = startedForLine && !isHoliday && !isOnBreak

    private fun buildBarViews(
        context: Context,
        snap: WidgetDisplaySnapshot
    ): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.notification_ongoing_bar)
        // 알림 본문 탭 = 앱 열기(setContentIntent)

        PayBarRenderer.bindAmount(views, snap, large = false, notification = true)
        val showGauge = snap.showAfterTax && snap.todayGrossWon > 0L
        views.setProgressBar(R.id.slim_tax_bar, 100, snap.netPct, false)
        views.setViewVisibility(R.id.slim_tax_bar, if (showGauge) View.VISIBLE else View.GONE)
        val startedForLine = snap.active != null && snap.live?.isPendingStart == false
        PayBarRenderer.bindStatus(views, snap)
        // 평일 일반 근무 중일 때만 라벨 축약, 휴일 근무 중 · 점심·휴게 중에는 상태 라벨 표시 유지
        if (shouldHideStatusLabel(startedForLine, snap.active?.isHoliday == true, snap.live?.isOnBreak == true)) {
            views.setViewVisibility(R.id.slim_status_on, View.GONE)
            views.setViewVisibility(R.id.slim_status_off, View.GONE)
            views.setViewVisibility(R.id.slim_status_sep, View.GONE)
        }

        views.setTextViewText(R.id.slim_rate, PayBarRenderer.perSecRateText(snap))
        views.setViewVisibility(R.id.slim_rate, if (startedForLine) View.VISIBLE else View.GONE)

        // 아랫줄 뒤 덩어리: " · 이번 달 2,442,365원" (세전/세후 보기 설정을 따르는 정산 누적).
        val monthAmount = "${WidgetDataHelper.formatWon(PayBarRenderer.accruedWon(snap))}원"
        views.setTextViewText(R.id.slim_month_amount, monthAmount)
        // 보이는 아랫줄만 센다: 근무 중이면 "00:00:00 · 이번 달 …원", 출근 대기면 "출근 대기 · 08:30 · 이번 달 …원".
        val lineChars = if (startedForLine) {
            val prefix = if (snap.live?.isOnBreak == true) "점심·휴게 중 · " else ""
            "${prefix}00:00:00 · 이번 달 $monthAmount".length
        } else {
            "출근 대기 · 08:30 · 이번 달 $monthAmount".length
        }
        views.setViewVisibility(
            R.id.slim_month_group,
            if (lineChars <= STATUS_LINE_MAX_CHARS) View.VISIBLE else View.GONE
        )
        views.setContentDescription(R.id.slim_month_group, "이번 달 누적 $monthAmount")
        return views
    }
}
