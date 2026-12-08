package com.salarycalc.app.domain

import com.salarycalc.app.data.ActiveSession
import com.salarycalc.app.data.BillingPeriod
import com.salarycalc.app.data.PeriodAdjustment
import com.salarycalc.app.data.PeriodSummary
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.data.WorkRecord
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
        val ratio = if (gross > 0L) gross.toDouble() / maxOf(reference.grossPay, gross) else 0.0
        val nonTaxableShare = (if (includeAdjustments) reference.nonTaxableBonuses.toDouble() else 0.0) +
            (if (reference.grossPay > 0L) settings.nonTaxableMonthly * ratio else 0.0)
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

    fun forPeriod(
        records: List<WorkRecord>, period: BillingPeriod, settings: SalarySettings,
        adjustments: List<PeriodAdjustment>, now: Long
    ): Amount {
        val gross = records.filter { SalaryCalculator.isInPeriod(it, period) }.sumOf { shiftGross(it, settings) }
        return settle(gross, reference(records, period, settings, adjustments, now), settings, true)
    }
}
