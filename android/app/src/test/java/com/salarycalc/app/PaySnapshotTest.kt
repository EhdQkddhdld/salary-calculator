package com.salarycalc.app

import com.salarycalc.app.data.ActiveSession
import com.salarycalc.app.data.PeriodAdjustment
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.domain.PaySnapshot
import com.salarycalc.app.domain.SalaryCalculator
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PaySnapshotTest {
    private val settings = SalarySettings(
        isConfigured = true, hourlyWage = 10_000.0, baseSalary = 2_000_000,
        defaultBreakMinutes = 90, useAutoInsurance = false, useSimplifiedTaxTable = false,
        employmentInsuranceRate = 0.15
    )

    private fun millis(day: String, hour: Int, minute: Int = 0) =
        LocalDateTime.parse("${day}T%02d:%02d:00".format(hour, minute))
            .atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

    private fun active(day: String, hour: Int = 8, minute: Int = 30) =
        millis(day, hour, minute).let { ActiveSession(it, it, false) }

    @Test
    fun nativeMonthlyMatchesWebFixtureAndNoticesAdjustmentImmediately() {
        val day = "2026-12-08"
        val now = millis(day, 18)
        val shift = PaySnapshot.project(active(day), now, settings)
        val period = SalaryCalculator.getBillingPeriod(LocalDate.parse(day), 16)
        val days = listOf("2026-12-07", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20",
            "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27")
        val records = days.map { PaySnapshot.project(active(it), millis(it, 17, 30), settings) }
        val projected = PaySnapshot.forPeriod(records + shift, period, settings, emptyList(), now)
        val saved = PaySnapshot.forPeriod(records + shift.copy(id = "saved"), period, settings, emptyList(), now)
        assertEquals(PaySnapshot.Amount(1_007_500, 856_375), projected)
        assertEquals(projected, saved)
        val withAdjustment = PaySnapshot.forPeriod(
            records + shift, period, settings,
            listOf(PeriodAdjustment(periodKey = "2026-11-16", label = "test", amount = 10000, isTaxable = false)), now
        )
        assertEquals(PaySnapshot.Amount(1_017_500, 866_375), withAdjustment)
        val next = PaySnapshot.project(active(day), now + 1000, settings)
        assertTrue(PaySnapshot.shiftGross(next, settings) > PaySnapshot.shiftGross(shift, settings))
    }

    @Test
    fun lunchWindowPausesTheRateAndWorkedTimerUntilLunchEnds() {
        val day = "2026-12-08"
        val configured = settings.copy(useBreakWindow = true)
        val start = millis(day, 8, 30)
        val first = SalaryCalculator.calculateLiveEarnings(start, millis(day, 12, 5), false, configured)
        val last = SalaryCalculator.calculateLiveEarnings(start, millis(day, 12, 45), false, configured)
        val end = SalaryCalculator.calculateLiveEarnings(start, millis(day, 13), false, configured)
        assertTrue(first.isOnBreak && last.isOnBreak && !end.isOnBreak)
        assertEquals(0.0, first.perSecRate, 0.0)
        assertEquals(first.timerText, last.timerText)
        assertEquals(first.totalLiveWon, last.totalLiveWon)
        assertTrue(end.perSecRate > 0.0)
    }

    @Test
    fun overnightProjectionBelongsToRecognizedStartDateWithoutStorageChanges() {
        val now = millis("2026-12-16", 2, 15)
        val shift = PaySnapshot.project(active("2026-12-15", 22, 0), now, settings)
        val old = SalaryCalculator.getBillingPeriod(LocalDate.parse("2026-12-15"), 16)
        val current = SalaryCalculator.getBillingPeriod(LocalDate.parse("2026-12-16"), 16)
        assertEquals(PaySnapshot.Amount(0, 0), PaySnapshot.forPeriod(listOf(shift), current, settings, emptyList(), now))
        assertEquals(
            PaySnapshot.forPeriod(listOf(shift.copy(id = "saved")), old, settings, emptyList(), now),
            PaySnapshot.forPeriod(listOf(shift), old, settings, emptyList(), now)
        )
        assertEquals(PaySnapshot.shiftGross(shift, settings), PaySnapshot.shiftGross(shift.copy(scheduledBreakMinutes = null), settings))
    }

    @Test
    fun fullPeriodWeekdaysReachExactMonthlyFixedBase() {
        val period = SalaryCalculator.getBillingPeriod(LocalDate.parse("2026-12-15"), 16)
        val allWeekdays = listOf(
            "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20",
            "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27",
            "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04",
            "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11",
            "2026-12-14", "2026-12-15"
        ).map { PaySnapshot.project(active(it), millis(it, 17, 30), settings) }
        val result = PaySnapshot.forPeriod(allWeekdays, period, settings, emptyList(), millis("2026-12-15", 18))
        assertEquals(PaySnapshot.Amount(2_000_000, 1_700_000), result)
    }
}
