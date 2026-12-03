package com.salarycalc.app.location

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.salarycalc.app.MainActivity
import com.salarycalc.app.R
import com.salarycalc.app.data.ActiveSession
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

object LocationNotificationHelper {

    private const val CHANNEL_ID = "salary_workplace_geofence"
    const val NOTIF_ID_CLOCK_IN = 2101
    const val NOTIF_ID_CLOCK_OUT = 2102
    const val NOTIF_ID_TEST_CLOCK_OUT = 2103

    private val timeFmt: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val existing = nm.getNotificationChannel(CHANNEL_ID)
            if (existing == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "회사 위치 출퇴근 알림",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "회사 도착 시 자동 출근/확인 및 이탈 시 15분 단위 퇴근 시각 선택 알림"
                }
                nm.createNotificationChannel(channel)
            }
        }
    }

    private fun formatTime(millis: Long): String {
        return Instant.ofEpochMilli(millis).atZone(ZoneId.systemDefault()).format(timeFmt)
    }

    private fun openAppPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            2100,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /**
     * 모드 B: 자동 출근 완료 알림 + 실수 시 원터치 [출근 취소] 버튼
     */
    fun showAutoClockInNotification(context: Context, rawMillis: Long, recognizedMillis: Long) {
        if (!LocationConfigStore(context).hasNotificationPermission()) return
        ensureChannel(context)

        val cancelIntent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = GeofenceBroadcastReceiver.ACTION_LOC_CANCEL_CLOCK_IN
            putExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, rawMillis)
        }
        val cancelPending = PendingIntent.getBroadcast(
            context,
            2110,
            cancelIntent,
            PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val cfg = LocationConfigStore(context).load()
        val rawStr = formatTime(rawMillis)
        val recStr = formatTime(recognizedMillis)
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle("자동 출근 완료 · 인정 $recStr")
            .setContentText("회사 도착($rawStr)이 감지되어 ${cfg.clockInUnitMinutes}분 단위 스냅으로 출근 기록을 시작했습니다.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openAppPendingIntent(context))
            .addAction(0, "출근 취소", cancelPending)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID_CLOCK_IN, notif)
    }

    /**
     * 모드 A: 회사 도착 감지 → [출근하기] 원터치 알림
     */
    fun showArrivalPromptNotification(context: Context, nowMillis: Long, snappedMillis: Long) {
        if (!LocationConfigStore(context).hasNotificationPermission()) return
        ensureChannel(context)

        val clockInIntent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = GeofenceBroadcastReceiver.ACTION_LOC_CLOCK_IN
            putExtra(GeofenceBroadcastReceiver.EXTRA_TIME_MILLIS, nowMillis)
        }
        val clockInPending = PendingIntent.getBroadcast(
            context,
            2111,
            clockInIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val recStr = formatTime(snappedMillis)
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle("회사 도착 감지 · 출근할까요?")
            .setContentText("버튼을 누르면 인정 출근 $recStr 기준으로 기록을 시작합니다.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openAppPendingIntent(context))
            .addAction(0, "$recStr 출근하기", clockInPending)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID_CLOCK_IN, notif)
    }

    /**
     * 퇴근 감지 알림: 이탈 시각 기준 설정 단위 2개 후보 + [직접 선택] 확장 버튼
     */
    fun showExitQuarterPromptNotification(
        context: Context,
        exitMillis: Long,
        earlierSlotMillis: Long,
        nearSlotMillis: Long,
        session: ActiveSession? = null
    ) {
        if (!LocationConfigStore(context).hasNotificationPermission()) return
        ensureChannel(context)
        val isTest = session == null

        val earlierStr = formatTime(earlierSlotMillis)
        val nearStr = formatTime(nearSlotMillis)
        val exitStr = formatTime(exitMillis)
        val clockOutAction = if (isTest) {
            GeofenceBroadcastReceiver.ACTION_LOC_TEST_CLOCK_OUT
        } else {
            GeofenceBroadcastReceiver.ACTION_LOC_CLOCK_OUT_AT
        }

        val opt1Intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = clockOutAction
            putExtra(GeofenceBroadcastReceiver.EXTRA_TIME_MILLIS, earlierSlotMillis)
            session?.let { putExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, it.rawStartEpochMillis) }
        }
        val opt1Pending = PendingIntent.getBroadcast(
            context,
            2121,
            opt1Intent,
            PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val opt2Intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = clockOutAction
            putExtra(GeofenceBroadcastReceiver.EXTRA_TIME_MILLIS, nearSlotMillis)
            session?.let { putExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, it.rawStartEpochMillis) }
        }
        val opt2Pending = PendingIntent.getBroadcast(
            context,
            2122,
            opt2Intent,
            PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val expandIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            session?.let { putExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, it.rawStartEpochMillis) }
            putExtra(GeofenceBroadcastReceiver.EXTRA_TIME_MILLIS, exitMillis)
        }
        val expandPending = if (isTest) {
            openAppPendingIntent(context)
        } else {
            PendingIntent.getActivity(
                context,
                2123,
                expandIntent,
                PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val prefix = if (isTest) "[테스트] " else ""
        val summary = if (isTest) {
            "퇴근 알림 미리보기입니다. 버튼을 눌러도 근무 기록은 그대로 유지돼요."
        } else {
            "퇴근 기록을 $earlierStr 또는 $nearStr 중 선택하거나 앱에서 확장 선택하세요."
        }
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle("${prefix}회사 이탈 ($exitStr) · 퇴근 시각 선택")
            .setContentText(summary)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(expandPending)
            .apply {
                if (session == null || earlierSlotMillis > session.recognizedStartEpochMillis) {
                    addAction(0, "$earlierStr 퇴근", opt1Pending)
                }
                if (session == null || nearSlotMillis > session.recognizedStartEpochMillis) {
                    addAction(0, "$nearStr 퇴근", opt2Pending)
                }
            }
            .addAction(0, if (isTest) "앱 열기" else "직접 선택", expandPending)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(if (isTest) NOTIF_ID_TEST_CLOCK_OUT else NOTIF_ID_CLOCK_OUT, notif)
    }

    fun cancel(context: Context, notifId: Int) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(notifId)
    }
}
