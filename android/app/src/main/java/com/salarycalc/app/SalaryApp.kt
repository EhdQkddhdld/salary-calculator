package com.salarycalc.app

import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.location.OngoingWorkNotificationHelper
import com.salarycalc.app.widget.SlimBarWidgetProvider

/**
 * 프로세스 수명 동안 화면 켜짐·잠금해제 이벤트를 보조 수신하는 Application 클래스.
 * - 지오펜스 자동 출근 등 백그라운드 시작 제한으로 OngoingWorkTickerService가 바로 뜨지 못했더라도,
 *   프로세스가 살아 있는 상태에서 화면이 켜지면 즉시 상시알림 금액을 갱신하고 서비스·알람을 재동기화한다.
 */
class SalaryApp : Application() {

    private val screenWakeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != Intent.ACTION_SCREEN_ON && intent.action != Intent.ACTION_USER_PRESENT) {
                return
            }
            val appCtx = context.applicationContext
            if (!OngoingWorkNotificationHelper.isEnabledAndPermitted(appCtx)) return
            if (SalaryRepository(appCtx).loadActiveSession() == null) return
            SlimBarWidgetProvider.refreshAllWidgets(appCtx)
        }
    }

    override fun onCreate() {
        super.onCreate()
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        try {
            ContextCompat.registerReceiver(
                this,
                screenWakeReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
        } catch (_: Exception) {
            // ignore
        }
    }
}
