package com.salarycalc.app.location

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock

/**
 * 상시알림의 deleteIntent 수신 (근무 중 '모두 지우기' 대응).
 * - syncLock 내부에서 최신 상태를 재조회해 퇴근 직후 좀비 알림 부활을 방지.
 * - 10초 내 3회 초과 연속 dismiss 시 OS/서드파티 앱 무한 루프를 차단.
 */
class OngoingNotificationDismissReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != OngoingWorkNotificationHelper.ACTION_ONGOING_DISMISSED) return
        if (!allowRepostNow()) return
        OngoingWorkNotificationHelper.syncFromCurrentState(context.applicationContext)
    }

    companion object {
        private const val WINDOW_MS = 10_000L
        private const val MAX_REPOSTS_IN_WINDOW = 3
        private val recentTimestamps = ArrayDeque<Long>()

        @Synchronized
        private fun allowRepostNow(): Boolean {
            val now = SystemClock.elapsedRealtime()
            while (recentTimestamps.isNotEmpty() && now - recentTimestamps.first() > WINDOW_MS) {
                recentTimestamps.removeFirst()
            }
            if (recentTimestamps.size >= MAX_REPOSTS_IN_WINDOW) return false
            recentTimestamps.addLast(now)
            return true
        }
    }
}
