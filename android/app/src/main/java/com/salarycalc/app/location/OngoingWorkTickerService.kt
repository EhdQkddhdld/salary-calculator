package com.salarycalc.app.location

import android.app.Notification
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.salarycalc.app.widget.WidgetDataHelper
import com.salarycalc.app.widget.WidgetDisplaySnapshot

/**
 * 근무 중 상시표시 알림창의 금액을 실시간으로 갱신하는 경량 포그라운드 서비스.
 * - 기존 상시알림(NOTIF_ID_ONGOING)을 그대로 포그라운드 알림으로 승격해 중복 알림을 만들지 않는다.
 * - 화면이 켜지거나(ACTION_SCREEN_ON) 잠금이 해제되면(ACTION_USER_PRESENT) 즉시 금액을 갱신하고,
 *   화면이 켜져 있는 동안에만 15초 주기로 갱신한다.
 * - 화면이 꺼지면(ACTION_SCREEN_OFF) 타이머를 즉시 중지해 배터리 소모를 최소화한다.
 * - 퇴근, 스위치 해제, 퇴근 알림 표시 시 즉시 종료된다.
 */
class OngoingWorkTickerService : Service() {

    private val handler = Handler(Looper.getMainLooper())
    private var screenReceiverRegistered = false

    private val tickRunnable = Runnable {
        refreshAndScheduleNext()
    }

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_ON,
                Intent.ACTION_USER_PRESENT -> {
                    handler.removeCallbacks(tickRunnable)
                    refreshAndScheduleNext()
                }
                Intent.ACTION_SCREEN_OFF -> {
                    handler.removeCallbacks(tickRunnable)
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
            addAction(Intent.ACTION_SCREEN_OFF)
        }
        try {
            ContextCompat.registerReceiver(
                this,
                screenReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            screenReceiverRegistered = true
        } catch (_: Exception) {
            screenReceiverRegistered = false
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val snap = WidgetDataHelper.computeSnapshot(this)
        val suppressed = OngoingWorkNotificationHelper.isSuppressedByExitPrompt(
            this,
            snap.active?.rawStartEpochMillis
        )
        val shouldRun = shouldRunService(
            hasActiveShift = snap.active != null,
            hasLive = snap.live != null,
            enabledAndPermitted = OngoingWorkNotificationHelper.isEnabledAndPermitted(this),
            suppressedByExitPrompt = suppressed
        )
        val notif = if (shouldRun) OngoingWorkNotificationHelper.buildNotification(this, snap) else null

        if (notif == null) {
            // startForegroundService 직후 퇴근/비활성 레이스 시 ForegroundServiceDidNotStartInTimeException 방지
            try {
                promoteForeground(OngoingWorkNotificationHelper.buildMinimalStopNotification(this))
            } catch (_: Exception) {
                // ignore
            }
            stopSelfCleanly()
            return START_NOT_STICKY
        }

        try {
            promoteForeground(notif)
        } catch (_: Exception) {
            stopSelfCleanly()
            return START_NOT_STICKY
        }

        handler.removeCallbacks(tickRunnable)
        if (isScreenInteractive()) {
            handler.postDelayed(tickRunnable, TICK_INTERVAL_MS)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        handler.removeCallbacks(tickRunnable)
        if (screenReceiverRegistered) {
            try {
                unregisterReceiver(screenReceiver)
            } catch (_: Exception) {
                // ignore
            }
            screenReceiverRegistered = false
        }
        super.onDestroy()
    }

    private fun promoteForeground(notif: Notification) {
        val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        } else {
            0
        }
        ServiceCompat.startForeground(
            this,
            OngoingWorkNotificationHelper.NOTIF_ID_ONGOING,
            notif,
            fgsType
        )
    }

    private fun refreshAndScheduleNext() {
        val snap = WidgetDataHelper.computeSnapshot(this)
        val suppressed = OngoingWorkNotificationHelper.isSuppressedByExitPrompt(
            this,
            snap.active?.rawStartEpochMillis
        )
        val keepRunning = shouldRunService(
            hasActiveShift = snap.active != null,
            hasLive = snap.live != null,
            enabledAndPermitted = OngoingWorkNotificationHelper.isEnabledAndPermitted(this),
            suppressedByExitPrompt = suppressed
        )
        if (!keepRunning) {
            stopSelfCleanly()
            return
        }
        OngoingWorkNotificationHelper.sync(this, snap)
        handler.removeCallbacks(tickRunnable)
        if (isScreenInteractive()) {
            handler.postDelayed(tickRunnable, TICK_INTERVAL_MS)
        }
    }

    private fun isScreenInteractive(): Boolean {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isInteractive
    }

    private fun stopSelfCleanly() {
        handler.removeCallbacks(tickRunnable)
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        } catch (_: Exception) {
            // ignore
        }
        stopSelf()
    }

    companion object {
        const val TICK_INTERVAL_MS = 15_000L
        const val ACTION_START = "com.salarycalc.app.ACTION_START_ONGOING_TICKER"

        @Volatile
        var isRunning: Boolean = false
            private set

        fun shouldRunService(
            hasActiveShift: Boolean,
            hasLive: Boolean,
            enabledAndPermitted: Boolean,
            suppressedByExitPrompt: Boolean
        ): Boolean = hasActiveShift && hasLive && enabledAndPermitted && !suppressedByExitPrompt

        fun sync(context: Context, snap: WidgetDisplaySnapshot) {
            val appContext = context.applicationContext
            val suppressed = OngoingWorkNotificationHelper.isSuppressedByExitPrompt(
                appContext,
                snap.active?.rawStartEpochMillis
            )
            val shouldRun = shouldRunService(
                hasActiveShift = snap.active != null,
                hasLive = snap.live != null,
                enabledAndPermitted = OngoingWorkNotificationHelper.isEnabledAndPermitted(appContext),
                suppressedByExitPrompt = suppressed
            )
            if (!shouldRun) {
                stop(appContext)
                return
            }
            if (isRunning) return
            try {
                val intent = Intent(appContext, OngoingWorkTickerService::class.java).apply {
                    action = ACTION_START
                }
                ContextCompat.startForegroundService(appContext, intent)
            } catch (_: Exception) {
                // 백그라운드 FGS 시작 제한 환경(지오펜스 자동출근 등)에서는 AlarmManager 폴백으로 동작
            }
        }

        fun stop(context: Context) {
            try {
                val appContext = context.applicationContext
                appContext.stopService(Intent(appContext, OngoingWorkTickerService::class.java))
            } catch (_: Exception) {
                // ignore
            }
        }
    }
}
