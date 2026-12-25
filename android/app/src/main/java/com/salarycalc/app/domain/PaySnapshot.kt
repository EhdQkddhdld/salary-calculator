package com.salarycalc.app.domain

import com.salarycalc.app.data.ActiveSession
import com.salarycalc.app.data.BillingPeriod
import com.salarycalc.app.data.PeriodAdjustment
import com.salarycalc.app.data.PeriodSummary
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.data.WorkRecord
import java.time.DayOfWeek
import kotlin.math.floor

/** Native projection for offline widgets. Kept in parity with web/src/domain/paySnapshot.ts. */
object PaySnapshot {
    data class Amount(val gross: Long, val net: Long)

    fun project(active: ActiveSession, end: Long, settings: SalarySettings): WorkRecord = WorkRecord(
        id = "live-preview",
        rawStartEpochMillis = active.rawStartEpochMillis,
        recognizedStartEpochMillis = active.recognizedStartEpochMillis,
        endEpochMillis = end,
        isHoliday = active.isHoliday,
        breakMinutes = settings.defaultBreakMinutes,
        scheduledBreakMinutes = settings.defaultBreakMinutes
    )

    fun shiftGross(record: WorkRecord, settings: SalarySettings): Long {
        val shift = SalaryCalculator.calculateRecordShift(record, settings, precise = true)
        return floor(shift.regularHours * settings.hourlyWage).toLong() + shift.totalExtraPay
    }

    fun settle(workGross: Long, reference: PeriodSummary, settings: SalarySettings, includeAdjustments: Boolean): Amount {
        val gross = workGross + if (includeAdjustments) reference.bonusAndExtraAllowance else 0L
        val nonTaxableBonus = if (includeAdjustments) reference.nonTaxableBonuses else 0L
        val taxableGrossForRatio = (gross - nonTaxableBonus).coerceAtLeast(0L)
        val refTaxableForRatio = (reference.grossPay - reference.nonTaxableBonuses).coerceAtLeast(0L)
        val ratio = if (taxableGrossForRatio > 0L && refTaxableForRatio > 0L) {
            (taxableGrossForRatio.toDouble() / maxOf(refTaxableForRatio, taxableGrossForRatio)).coerceAtMost(1.0)
        } else 0.0
        val nonTaxableShare = nonTaxableBonus.toDouble() +
            (if (refTaxableForRatio > 0L) settings.nonTaxableMonthly * ratio else 0.0)
        val taxableForEmpIns = (gross - nonTaxableShare).coerceAtLeast(0.0)
        val proportionalDeduction = (reference.incomeTax + reference.localIncomeTax + reference.healthInsuranceBase +
            reference.healthInsuranceLongTerm + reference.nationalPension + reference.unionFee) * ratio +
            taxableForEmpIns * settings.employmentInsuranceRate +
            (if (includeAdjustments) reference.extraDeduction else 0L)
        return Amount(gross, floor(gross - proportionalDeduction).toLong().coerceAtLeast(0L))
    }

    fun reference(records: List<WorkRecord>, period: BillingPeriod, settings: SalarySettings, adjustments: List<PeriodAdjustment>, now: Long) =
        SalaryCalculator.calculatePeriodSummary(
            records.sortedWith(compareByDescending<WorkRecord> { it.recognizedStartEpochMillis }
                .thenByDescending { it.endEpochMillis }.thenByDescending { it.isHoliday }
                .thenByDescending { it.breakMinutes }.thenByDescending { it.scheduledBreakMinutes ?: -1 }),
            period, settings, nowMillis = now, adjustments = adjustments
        )

    fun countWeekdaysInPeriod(period: BillingPeriod): Int {
        var count = 0
        var cur = period.startDate
        while (!cur.isAfter(period.endDate)) {
            if (cur.dayOfWeek != DayOfWeek.SATURDAY && cur.dayOfWeek != DayOfWeek.SUNDAY) count++
            cur = cur.plusDays(1)
        }
        return count
    }

    fun forPeriod(
        records: List<WorkRecord>, period: BillingPeriod, settings: SalarySettings,
        adjustments: List<PeriodAdjustment>, now: Long
    ): Amount {
        val shifts = records.filter { SalaryCalculator.isInPeriod(it, period) }
            .map { SalaryCalculator.calculateRecordShift(it, settings, precise = true) }
        val rawBase = shifts.sumOf { floor(it.regularHours * settings.hourlyWage).toLong() }
        val extra = shifts.sumOf { it.totalExtraPay }
        val fixedBaseTotal = settings.fixedBaseTotal
        val weekdays = countWeekdaysInPeriod(period)
        val regularDayUnits = shifts.sumOf { s ->
            if (s.scheduledRegularHours > 0.0) s.regularHours / s.scheduledRegularHours else 0.0
        }
        val baseAccrued = if (fixedBaseTotal > 0L && weekdays > 0) {
            floor(fixedBaseTotal.toDouble() * minOf(1.0, regularDayUnits / weekdays.toDouble())).toLong()
        } else {
            rawBase
        }
        return settle(baseAccrued + extra, reference(records, period, settings, adjustments, now), settings, true)
    }
}
