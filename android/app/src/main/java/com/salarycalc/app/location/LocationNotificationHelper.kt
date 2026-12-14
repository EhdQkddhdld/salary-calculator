package com.salarycalc.app.location

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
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

    private const val EXTRA_PROMPT_SESSION = "com.salarycalc.app.CLOCK_OUT_PROMPT_SESSION"
    private const val EXTRA_PROMPT_EXIT = "com.salarycalc.app.CLOCK_OUT_PROMPT_EXIT"

    internal fun activeClockOutPrompt(context: Context): ClockOutPromptEvent? = runCatching {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val extras = manager.activeNotifications.firstOrNull { it.id == NOTIF_ID_CLOCK_OUT }
            ?.notification?.extras ?: return@runCatching null
        if (!extras.containsKey(EXTRA_PROMPT_SESSION) || !extras.containsKey(EXTRA_PROMPT_EXIT)) {
            return@runCatching null
        }
        val session = extras.getLong(EXTRA_PROMPT_SESSION, -1L)
        val exit = extras.getLong(EXTRA_PROMPT_EXIT, -1L)
        if (session <= 0L || exit <= 0L) return@runCatching null
        ClockOutPromptEvent(session, exit)
    }.getOrNull()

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

    private fun postAttendanceNotification(context: Context, id: Int, notification: Notification) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
            nm.notify(id, notification)
        } catch (_: SecurityException) {
            return
        }

        // Logging is best-effort and must never interfere with posting the notification.
        try {
            if (!nm.areNotificationsEnabled() ||
                nm.getNotificationChannel(CHANNEL_ID)?.importance == NotificationManager.IMPORTANCE_NONE
            ) return

            val title = notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
            if (title.isBlank()) return
            val body = notification.extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
            AttendanceNotificationHistory.record(context, title, body, System.currentTimeMillis())
        } catch (_: Exception) {
            // The post already occurred; a local history error is not a failed notification.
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

        val text = LocationConfigStore(context).notificationText()
        val recStr = formatTime(recognizedMillis)
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle(text.optString("inTitle").ifBlank { "자동 출근 완료 · $recStr" })
            .setContentText(text.optString("inBody").ifBlank { "출근완료~" })
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openAppPendingIntent(context))
            .addAction(0, "출근 취소", cancelPending)
            .build()

        postAttendanceNotification(context, NOTIF_ID_CLOCK_IN, notif)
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

        val text = LocationConfigStore(context).notificationText()
        val recStr = formatTime(snappedMillis)
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle(text.optString("inTitle").ifBlank { "출근 했나요?" })
            .setContentText(text.optString("inBody").ifBlank { "출근 $recStr" })
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openAppPendingIntent(context))
            .addAction(0, "$recStr 출근하기", clockInPending)
            .build()

        postAttendanceNotification(context, NOTIF_ID_CLOCK_IN, notif)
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
        val store = LocationConfigStore(context)
        val isTest = session == null
        if (session != null &&
            !store.armClockOutPrompt(ClockOutPromptEvent(session.rawStartEpochMillis, exitMillis))
        ) return
        if (!store.hasNotificationPermission()) return
        ensureChannel(context)

        val earlierStr = formatTime(earlierSlotMillis)
        val nearStr = formatTime(nearSlotMillis)
        val clockOutAction = if (isTest) {
            GeofenceBroadcastReceiver.ACTION_LOC_TEST_CLOCK_OUT
        } else {
            GeofenceBroadcastReceiver.ACTION_LOC_CLOCK_OUT_AT
        }

        val opt1Intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = clockOutAction
            putExtra(GeofenceBroadcastReceiver.EXTRA_TIME_MILLIS, earlierSlotMillis)
            session?.let {
                putExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, it.rawStartEpochMillis)
                putExtra(GeofenceBroadcastReceiver.EXTRA_EXIT_EVENT_MILLIS, exitMillis)
            }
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
            session?.let {
                putExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, it.rawStartEpochMillis)
                putExtra(GeofenceBroadcastReceiver.EXTRA_EXIT_EVENT_MILLIS, exitMillis)
            }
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

        val text = LocationConfigStore(context).notificationText()
        val prefix = if (isTest) "[테스트] " else ""
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle(prefix + text.optString("outTitle").ifBlank { "퇴근 했나요?" })
            .setContentText(
                listOfNotNull(
                    text.optString("outBody").ifBlank {
                        if (session != null && earlierSlotMillis < session.recognizedStartEpochMillis) {
                            "$nearStr 퇴근"
                        } else "$earlierStr 또는 $nearStr?"
                    },
                    session?.let { clockOutBeforeStartWarning(context, it.recognizedStartEpochMillis, nearSlotMillis) }
                ).joinToString(" · ")
            )
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(expandPending)
            .apply {
                if (session != null) addExtras(Bundle().apply {
                    putLong(EXTRA_PROMPT_SESSION, session.rawStartEpochMillis)
                    putLong(EXTRA_PROMPT_EXIT, exitMillis)
                })
            }
            .apply {
                if (session == null || earlierSlotMillis >= session.recognizedStartEpochMillis) {
                    addAction(0, "$earlierStr 퇴근", opt1Pending)
                }
                addAction(0, "$nearStr 퇴근", opt2Pending)
            }
            .addAction(0, if (isTest) "앱 열기" else "직접 선택", expandPending)
            .build()

        postAttendanceNotification(context, if (isTest) NOTIF_ID_TEST_CLOCK_OUT else NOTIF_ID_CLOCK_OUT, notif)
        if (!isTest) {
            OngoingWorkNotificationHelper.cancel(context)
        }
    }


    /**
     * 자동 퇴근 완료 알림. 실수 시 [퇴근 취소]로 근무 중 상태를 되돌린다.
     */
    fun showAutoClockOutNotification(
        context: Context,
        rawStartMillis: Long,
        endMillis: Long,
        isTest: Boolean = false,
        recognizedStartMillis: Long? = null
    ) {
        if (!LocationConfigStore(context).hasNotificationPermission()) return
        ensureChannel(context)
        val endStr = formatTime(endMillis)
        val text = LocationConfigStore(context).notificationText()
        val prefix = if (isTest) "[테스트] " else ""

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_app_launcher)
            .setContentTitle(prefix + text.optString("outTitle").ifBlank { "자동 퇴근 완료 · $endStr" })
            .setContentText(
                listOfNotNull(
                    text.optString("outBody").ifBlank { "퇴근완료~" },
                    recognizedStartMillis?.let { clockOutBeforeStartWarning(context, it, endMillis) }
                ).joinToString(" · ")
            )
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openAppPendingIntent(context))

        if (!isTest) {
            val cancelIntent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
                action = GeofenceBroadcastReceiver.ACTION_LOC_CANCEL_CLOCK_OUT
                putExtra(GeofenceBroadcastReceiver.EXTRA_SESSION_START_MILLIS, rawStartMillis)
                putExtra(GeofenceBroadcastReceiver.EXTRA_TIME_MILLIS, endMillis)
            }
            val cancelPending = PendingIntent.getBroadcast(
                context,
                2130,
                cancelIntent,
                PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.addAction(0, "퇴근 취소", cancelPending)
        }

        postAttendanceNotification(context, if (isTest) NOTIF_ID_TEST_CLOCK_OUT else NOTIF_ID_CLOCK_OUT, builder.build())
    }

    internal fun clockOutBeforeStartWarning(context: Context, startMillis: Long, endMillis: Long): String? =
        if (endMillis < startMillis) {
            context.getString(R.string.clock_out_before_start, formatTime(startMillis))
        } else null

    /** Never cancel a newer exit prompt or an auto-clock-out undo notification. */
    internal fun cancelActiveClockOutPrompt(context: Context, expectedEvent: ClockOutPromptEvent? = null) {
        val event = activeClockOutPrompt(context) ?: return
        if (expectedEvent == null || event == expectedEvent) cancel(context, NOTIF_ID_CLOCK_OUT)
    }

    fun cancel(context: Context, notifId: Int) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(notifId)
    }
}
