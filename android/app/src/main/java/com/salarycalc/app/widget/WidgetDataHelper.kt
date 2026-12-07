package com.salarycalc.app.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import com.salarycalc.app.MainActivity
import com.salarycalc.app.data.ActiveSession
import com.salarycalc.app.data.BillingPeriod
import com.salarycalc.app.data.LiveEarningsSnapshot
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.domain.SalaryCalculator
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.roundToLong

data class WidgetDisplaySnapshot(
    val period: BillingPeriod,
    val active: ActiveSession?,
    val live: LiveEarningsSnapshot?,
    val accruedNetPay: Long,
    val todayGrossWon: Long,
    val todayNetWon: Long,
    val todayTaxWon: Long,
    val perSecNetRate: Double,
    val netPct: Int,
    val taxPct: Int,
    val nowMillis: Long
)

object WidgetDataHelper {

    val wonFormat: NumberFormat = NumberFormat.getNumberInstance(Locale.KOREA)
    val timeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    private const val TICKER_INTERVAL_MS = 60_000L
    private const val REQ_TICKER_ALARM = 2209

    fun computeSnapshot(context: Context): WidgetDisplaySnapshot {
        val repo = SalaryRepository(context)
        val settings = repo.loadSettings()
        val records = repo.loadRecords()
        val adjustments = repo.loadAdjustments()
        val active = repo.loadActiveSession()
        val nowMillis = System.currentTimeMillis()
        val today = LocalDate.now()
        val period = SalaryCalculator.getBillingPeriod(today, settings.periodStartDay)

        val monthly = SalaryCalculator.calculatePeriodSummary(
            records = records,
            period = period,
            settings = settings,
            activeStartMillis = active?.recognizedStartEpochMillis,
            activeIsHoliday = active?.isHoliday ?: false,
            nowMillis = nowMillis,
            adjustments = adjustments
        )
        val daily = SalaryCalculator.calculateDailySummary(
            date = today,
            records = records,
            settings = settings,
            activeStartMillis = active?.recognizedStartEpochMillis,
            activeIsHoliday = active?.isHoliday ?: false,
            nowMillis = nowMillis
        )
        val live = if (active != null) {
            SalaryCalculator.calculateLiveEarnings(
                recognizedStartMillis = active.recognizedStartEpochMillis,
                nowMillis = nowMillis,
                isHoliday = active.isHoliday,
                settings = settings
            )
        } else {
            null
        }

        // 16~15 정산 기간 실제 일 누적 급여 + 비례 세금/공제
        val regularHoursByDate = mutableMapOf<LocalDate, Double>()
        var extraAccrued = 0L
        for (r in records) {
            if (!SalaryCalculator.isInPeriod(r, period)) continue
            val b = SalaryCalculator.calculateRecordShift(r, settings)
            if (b.regularHours > 0.0) {
                val date = SalaryCalculator.recordDate(r)
                regularHoursByDate[date] = maxOf(regularHoursByDate[date] ?: 0.0, b.scheduledRegularHours)
            }
            extraAccrued += b.totalExtraPay
        }
        var baseAccrued = regularHoursByDate.values.sumOf { (it * settings.hourlyWage).roundToLong() }
        var liveCarry = 0L
        if (active != null && live != null && !live.isPendingStart) {
            val activeDate = Instant.ofEpochMilli(active.recognizedStartEpochMillis)
                .atZone(ZoneId.systemDefault())
                .toLocalDate()
            if (!activeDate.isBefore(period.startDate) && !activeDate.isAfter(period.endDate)) {
                if (!regularHoursByDate.containsKey(activeDate)) {
                    baseAccrued += live.baseAccrued
                    liveCarry = live.totalLiveWon - (live.baseAccrued + live.extraAccrued)
                }
                extraAccrued += live.extraAccrued
            }
        }
        val accruedGross = baseAccrued + extraAccrued + liveCarry + monthly.bonusAndExtraAllowance
        val refGross = maxOf(monthly.grossPay, accruedGross)
        val ratio = if (refGross > 0L && accruedGross > 0L) {
            minOf(1.0, accruedGross.toDouble() / refGross.toDouble())
        } else {
            0.0
        }
        val incTax = SalaryCalculator.floorToTen(monthly.incomeTax * ratio)
        val localTax = SalaryCalculator.floorToTen(incTax * 0.1)
        val hBase = SalaryCalculator.floorToTen(monthly.healthInsuranceBase * ratio)
        val hLtc = SalaryCalculator.floorToTen(monthly.healthInsuranceLongTerm * ratio)
        val pen = SalaryCalculator.floorToTen(monthly.nationalPension * ratio)
        val emp = SalaryCalculator.floorToTen(accruedGross * settings.employmentInsuranceRate)
        val union = SalaryCalculator.floorToTen(monthly.unionFee * ratio)
        val accruedDed = if (accruedGross > 0L) {
            incTax + localTax + hBase + hLtc + pen + emp + union + monthly.extraDeduction
        } else {
            monthly.extraDeduction
        }
        val accruedNetPay = (accruedGross - accruedDed).coerceAtLeast(0L)

        // 실효 세금·4대보험 공제율 (일회성 기타공제 제외)
        val regularDed = (monthly.totalDeduction - monthly.extraDeduction).coerceAtLeast(0L)
        val effectiveTaxRate = if (monthly.grossPay > 0L) {
            (regularDed.toDouble() / monthly.grossPay.toDouble()).coerceIn(0.0, 0.6)
        } else {
            0.0
        }
        val netFactor = 1.0 - effectiveTaxRate

        val todayGrossWon = if (live != null) live.totalLiveWon else daily.totalDailyPay
        val todayNetWon = floor(todayGrossWon * netFactor).toLong().coerceAtLeast(0L)
        val todayTaxWon = (todayGrossWon - todayNetWon).coerceAtLeast(0L)
        val perSecNetRate = if (live != null) live.perSecRate * netFactor else 0.0
        val netPct = if (todayGrossWon > 0L) {
            ((todayNetWon.toDouble() / todayGrossWon.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
        } else {
            100
        }
        val taxPct = if (todayGrossWon > 0L) 100 - netPct else 0

        return WidgetDisplaySnapshot(
            period = period,
            active = active,
            live = live,
            accruedNetPay = accruedNetPay,
            todayGrossWon = todayGrossWon,
            todayNetWon = todayNetWon,
            todayTaxWon = todayTaxWon,
            perSecNetRate = perSecNetRate,
            netPct = netPct,
            taxPct = taxPct,
            nowMillis = nowMillis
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

    fun toggleWorkPendingIntent(context: Context, reqCode: Int): PendingIntent {
        val intent = Intent(context, SlimBarWidgetProvider::class.java).apply {
            action = SlimBarWidgetProvider.ACTION_TOGGLE_WORK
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
     * 근무 중이고 홈 위젯이 배치돼 있거나 상시표시 알림창이 켜져 있을 때만 비-웨이크업 1분 주기 갱신 예약.
     * 화면이 꺼져 있을 때는 CPU를 깨우지 않으며, 퇴근 시 즉시 알람을 해제합니다.
     */
    fun syncTickerAlarm(context: Context, isWorking: Boolean) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = refreshPendingIntent(context, REQ_TICKER_ALARM)
        val needTicker = hasAnyWidgetPlaced(context) ||
            com.salarycalc.app.location.OngoingWorkNotificationHelper.isEnabledAndPermitted(context)
        if (!isWorking || !needTicker) {
            am.cancel(pending)
            return
        }
        val triggerAt = SystemClock.elapsedRealtime() + TICKER_INTERVAL_MS
        try {
            am.set(AlarmManager.ELAPSED_REALTIME, triggerAt, pending)
        } catch (_: Exception) {
            // ignore OS alarm restrictions safely
        }
    }

    private fun hasAnyWidgetPlaced(context: Context): Boolean {
        val mgr = AppWidgetManager.getInstance(context)
        return mgr.getAppWidgetIds(ComponentName(context, SlimBarWidgetProvider::class.java)).isNotEmpty()
    }
}
