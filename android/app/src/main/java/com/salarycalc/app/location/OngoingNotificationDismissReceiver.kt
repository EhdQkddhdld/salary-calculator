package com.salarycalc.app.location

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.salarycalc.app.widget.WidgetDataHelper

/**
 * 상시알림의 deleteIntent 수신 (t23u: 모두 지우기에도 근무 중 상시알림이 남아야 함).
 * - 사용자가 알림을 지웠을 때만 시스템이 보낸다. 앱이 nm.cancel()로 지운 경우(퇴근 · 취소 · 스위치 끔)에는 오지 않는다.
 * - 상태는 위젯 · 알림 갱신(SlimBarWidgetProvider.refreshAllWidgets)과 똑같이 WidgetDataHelper.computeSnapshot으로 읽는다.
 *   저장소는 읽기만 하고 바꾸지 않는다.
 * - 근무 중이고 상시알림이 켜져 있을 때만 같은 헬퍼로 다시 띄운다. 퇴근 뒤라면 아무것도 하지 않는다.
 * - 매니페스트에 exported=false로 등록. 포그라운드 서비스 없음.
 */
class OngoingNotificationDismissReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != OngoingWorkNotificationHelper.ACTION_ONGOING_DISMISSED) return
        val snap = WidgetDataHelper.computeSnapshot(context)
        val repost = OngoingWorkNotificationHelper.shouldRepostAfterDismiss(
            hasActiveShift = snap.active != null,
            hasLive = snap.live != null,
            enabledAndPermitted = OngoingWorkNotificationHelper.isEnabledAndPermitted(context)
        )
        if (repost) {
            OngoingWorkNotificationHelper.sync(context.applicationContext, snap)
        }
    }
}
