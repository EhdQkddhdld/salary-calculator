package com.salarycalc.app.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import com.salarycalc.app.MainActivity
import com.salarycalc.app.data.ActiveSession
import com.salarycalc.app.data.BillingPeriod
import com.salarycalc.app.data.LiveEarningsSnapshot
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.domain.PaySnapshot
import com.salarycalc.app.domain.SalaryCalculator
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt
import kotlin.math.roundToLong

data class WidgetDisplaySnapshot(
    val period: BillingPeriod,
    val active: ActiveSession?,
    val live: LiveEarningsSnapshot?,
    val accruedGrossPay: Long,
    val accruedNetPay: Long,
    val todayGrossWon: Long,
    val todayNetWon: Long,
    val todayTaxWon: Long,
    val perSecNetRate: Double,
    val netPct: Int,
    val taxPct: Int,
    val showAfterTax: Boolean,
    val nowMillis: Long,
    /** 오늘 근무 시간(시간 단위, 표시용). 퇴근 후 위젯 보조 줄 "퇴근 · 8시간 15분"에 쓴다. */
    val todayWorkedHours: Double = 0.0,
    /** 오늘 완료된 퇴근 기록 존재 여부 (0분 퇴근 기록도 "퇴근"으로 표시). */
    val hasTodayCompletedRecord: Boolean = false,
    /** 진행 중 근무의 휴게 차감 실근무 시간(ms). 위젯·상시알림 Chronometer 기준에 사용. */
    val liveWorkedMillis: Long = 0L,
    val liveTimerPaused: Boolean = false,
    val accentColor: String = "#34d399",
    val secondaryTextColor: String = "#a3a9b5"
)

object WidgetDataHelper {

    private val wonFormatLocal = ThreadLocal.withInitial { NumberFormat.getNumberInstance(Locale.KOREA) }
    val timeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    fun formatWon(amount: Long): String = wonFormatLocal.get()!!.format(amount)

    private const val TICKER_INTERVAL_MS = 60_000L
    private const val REQ_TICKER_ALARM = 2209

    fun computeSnapshot(context: Context): WidgetDisplaySnapshot {
        val (settings, records, adjustments, active) = SalaryRepository(context).loadPayState()
        val nowMillis = System.currentTimeMillis()
        val today = Instant.ofEpochMilli(nowMillis).atZone(ZoneId.systemDefault()).toLocalDate()
        val period = SalaryCalculator.getBillingPeriod(today, settings.periodStartDay)
        val projected = active?.takeIf { nowMillis > it.recognizedStartEpochMillis }
            ?.let { PaySnapshot.project(it, nowMillis, settings) }
        val allRecords = if (projected != null) listOf(projected) + records else records
        val periodAmount = PaySnapshot.forPeriod(allRecords, period, settings, adjustments, nowMillis)
        val accruedGrossPay = periodAmount.gross
        val accruedNetPay = periodAmount.net
        val uiPrefs = context.getSharedPreferences(
            com.salarycalc.app.bridge.SalaryJsBridge.UI_PREFS, Context.MODE_PRIVATE
        )
        val rawAfterTax = uiPrefs.getString(
            com.salarycalc.app.bridge.SalaryJsBridge.PAY_DISPLAY_AFTER_TAX, null
        ) ?: context.getSharedPreferences("salary_ui_prefs", Context.MODE_PRIVATE)
            .getString("pay_display_after_tax", "false")
        val showAfterTax = rawAfterTax == "true"
        val projectedShift = projected?.let { record ->
            SalaryCalculator.calculateRecordShift(record, settings, precise = true)
        }
        val live = active?.let {
            SalaryCalculator.calculateLiveEarnings(
                it.recognizedStartEpochMillis, nowMillis, it.isHoliday, settings, projectedShift
            )
        }
        val liveWorkedMillis = ((projectedShift?.totalWorkedHours ?: 0.0) * 3_600_000.0).roundToLong().coerceAtLeast(0L)
        val workDate = projected?.let { SalaryCalculator.recordDate(it) } ?: today
        val completedTodayRecords = records.filter { SalaryCalculator.recordDate(it) == workDate }
        val todayRecords = if (projected != null) listOf(projected) + completedTodayRecords else completedTodayRecords
        val workPeriod = SalaryCalculator.getBillingPeriod(workDate, settings.periodStartDay)
        val workReference = PaySnapshot.reference(allRecords, workPeriod, settings, adjustments, nowMillis)
        val todayAmounts = todayRecords.map { rec ->
            val grossWon = if (projected != null && rec.id == projected.id && live != null) {
                live.totalLiveWon
            } else {
                PaySnapshot.shiftGross(rec, settings)
            }
            PaySnapshot.settle(grossWon, workReference, settings, false)
        }
        val todayGrossWon = todayAmounts.sumOf { it.gross }
        val todayNetWon = todayAmounts.sumOf { it.net }
        val todayTaxWon = todayGrossWon - todayNetWon
        val perSecNetRate = if (live != null && todayGrossWon > 0) {
            live.perSecRate * todayNetWon / todayGrossWon
        } else {
            live?.perSecRate ?: 0.0
        }
        val netPct = if (todayGrossWon > 0L) {
            ((todayNetWon.toDouble() / todayGrossWon.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
        } else {
            100
        }
        val taxPct = if (todayGrossWon > 0L) 100 - netPct else 0
        // 표시 전용: 기존 근무시간 계산을 그대로 불러 합친다 (계산 로직 변경 없음).
        val todayWorkedHours = todayRecords.sumOf {
            SalaryCalculator.calculateRecordShift(it, settings, precise = true).totalWorkedHours
        }

        return WidgetDisplaySnapshot(
            period = period,
            active = active,
            live = live,
            accruedGrossPay = accruedGrossPay,
            accruedNetPay = accruedNetPay,
            todayGrossWon = todayGrossWon,
            todayNetWon = todayNetWon,
            todayTaxWon = todayTaxWon,
            perSecNetRate = perSecNetRate,
            netPct = netPct,
            taxPct = taxPct,
            showAfterTax = showAfterTax,
            nowMillis = nowMillis,
            todayWorkedHours = todayWorkedHours,
            hasTodayCompletedRecord = completedTodayRecords.isNotEmpty(),
            liveWorkedMillis = liveWorkedMillis,
            liveTimerPaused = active != null && isLiveTimerPausedForWidget(
                useBreakWindow = settings.useBreakWindow,
                isOnBreak = live?.isOnBreak == true,
                elapsedMillis = nowMillis - active.recognizedStartEpochMillis,
                defaultBreakMinutes = settings.defaultBreakMinutes
            ),
            accentColor = settings.accentColor,
            secondaryTextColor = settings.secondaryTextColor
        )
    }

    fun openAppPendingIntent(context: Context, reqCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        return PendingIntent.getActivity(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun attendanceActionPendingIntent(
        context: Context,
        reqCode: Int,
        sessionStartMillis: Long?
    ): PendingIntent {
        val intent = Intent(context, SlimBarWidgetProvider::class.java).apply {
            if (sessionStartMillis == null) {
                action = SlimBarWidgetProvider.ACTION_CLOCK_IN
            } else {
                action = SlimBarWidgetProvider.ACTION_CLOCK_OUT
                putExtra(SlimBarWidgetProvider.EXTRA_SESSION_START_MILLIS, sessionStartMillis)
                // Unlike extras, data participates in PendingIntent identity. A new shift may
                // never rewrite the session token already attached to an older rendered button.
                data = Uri.parse("salary-attendance:clock-out/$sessionStartMillis")
            }
        }
        return PendingIntent.getBroadcast(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun refreshPendingIntent(context: Context, reqCode: Int): PendingIntent {
        val intent = Intent(context, SlimBarWidgetProvider::class.java).apply {
            action = SlimBarWidgetProvider.ACTION_REFRESH_WIDGET
        }
        return PendingIntent.getBroadcast(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /**
     * 근무 중이고 상시표시 알림창이 켜져 있을 때만 비-웨이크업 1분 주기 갱신 예약.
     * 화면이 꺼져 있을 때는 CPU를 깨우지 않으며, 퇴근 시 즉시 알람을 해제합니다.
     */
    internal fun isLiveTimerPausedForWidget(
        useBreakWindow: Boolean,
        isOnBreak: Boolean,
        elapsedMillis: Long,
        defaultBreakMinutes: Int
    ): Boolean {
        if (isOnBreak) return true
        if (useBreakWindow) return false
        return SalaryCalculator.isLiveTimerPaused(elapsedMillis, defaultBreakMinutes)
    }

    internal fun shouldSuppressTickerForPrompt(
        promptSessionStartMillis: Long?,
        activeSessionStartMillis: Long?
    ): Boolean {
        if (promptSessionStartMillis == null) return false
        return activeSessionStartMillis == null || promptSessionStartMillis == activeSessionStartMillis
    }

    /**
     * 다음 갱신 알람까지의 지연(ms)을 계산한다.
     * 출근 대기 구간(now < recognizedStart)에서는 정규 출근 시작 정각(+0.5초 버퍼)을 넘기지 않도록
     * 남은 시간과 기본 1분 주기 중 더 짧은 값을 사용한다.
     */
    internal fun computeNextTickerDelayMillis(
        nowMillis: Long,
        recognizedStartEpochMillis: Long?,
        intervalMs: Long = TICKER_INTERVAL_MS
    ): Long {
        if (recognizedStartEpochMillis != null && recognizedStartEpochMillis > nowMillis) {
            val untilStart = (recognizedStartEpochMillis - nowMillis) + 500L
            return minOf(intervalMs, untilStart).coerceAtLeast(1_000L)
        }
        return intervalMs
    }

    fun syncTickerAlarm(
        context: Context,
        isWorking: Boolean,
        activeSessionStartMillis: Long? = null,
        recognizedStartEpochMillis: Long? = null
    ) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = refreshPendingIntent(context, REQ_TICKER_ALARM)
        val prompt = com.salarycalc.app.location.LocationNotificationHelper.activeClockOutPrompt(context)
        val suppressedByExitPrompt = shouldSuppressTickerForPrompt(
            promptSessionStartMillis = prompt?.sessionStartMillis,
            activeSessionStartMillis = activeSessionStartMillis
        )
        val needTicker = isWorking && !suppressedByExitPrompt &&
            com.salarycalc.app.location.OngoingWorkNotificationHelper.isEnabledAndPermitted(context)
        if (!needTicker) {
            am.cancel(pending)
            return
        }
        try {
            val delayMs = computeNextTickerDelayMillis(
                nowMillis = System.currentTimeMillis(),
                recognizedStartEpochMillis = recognizedStartEpochMillis
            )
            val triggerAt = SystemClock.elapsedRealtime() + delayMs
            val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
            if (canExact) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pending)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pending)
            }
        } catch (_: Exception) {
            try {
                val triggerAt = SystemClock.elapsedRealtime() + TICKER_INTERVAL_MS
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pending)
            } catch (_: Exception) {
                // ignore OS alarm restrictions safely
            }
        }
    }
}
