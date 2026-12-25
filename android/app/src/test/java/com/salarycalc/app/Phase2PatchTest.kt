package com.salarycalc.app

import com.salarycalc.app.data.PeriodAdjustment
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.data.WorkRecord
import com.salarycalc.app.domain.PaySnapshot
import com.salarycalc.app.domain.SalaryCalculator
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class Phase2PatchTest {
    private val baseSettings = SalarySettings(
        isConfigured = true,
        hourlyWage = 10_000.0,
        baseSalary = 2_000_000,
        useBreakWindow = true,
        lunchStartHour = 12,
        lunchStartMinute = 0,
        lunchEndHour = 13,
        lunchEndMinute = 0,
        morningBreakMinutes = 15,
        afternoonBreakMinutes = 15,
        defaultBreakMinutes = 90
    )

    private fun millis(day: String, hour: Int, minute: Int = 0): Long =
        LocalDateTime.parse("${day}T%02d:%02d:00".format(hour, minute))
            .atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

    @Test
    fun c4_avoids15MinBackwardJumpAt4hAnd8h() {
        val s = baseSettings.copy(lunchStartHour = 18, lunchStartMinute = 0, lunchEndHour = 19, lunchEndMinute = 0)
        val start = millis("2026-12-08", 8, 0)
        val at239 = SalaryCalculator.calculateShift(start, start + 239 * 60_000L, false, 90, s, 90)
        val at240 = SalaryCalculator.calculateShift(start, start + 240 * 60_000L, false, 90, s, 90)
        val at245 = SalaryCalculator.calculateShift(start, start + 245 * 60_000L, false, 90, s, 90)
        val at479 = SalaryCalculator.calculateShift(start, start + 479 * 60_000L, false, 90, s, 90)
        val at480 = SalaryCalculator.calculateShift(start, start + 480 * 60_000L, false, 90, s, 90)
        val at485 = SalaryCalculator.calculateShift(start, start + 485 * 60_000L, false, 90, s, 90)

        assertTrue(at240.totalWorkedHours >= at239.totalWorkedHours)
        assertTrue(at245.totalWorkedHours >= at240.totalWorkedHours)
        assertTrue(at480.totalWorkedHours >= at479.totalWorkedHours)
        assertTrue(at485.totalWorkedHours >= at480.totalWorkedHours)
        assertEquals(at240.totalWorkedHours, at245.totalWorkedHours, 0.0001)
    }

    @Test
    fun c5_lunchStartEqualsLunchEndDoesNotCreate24HourBreak() {
        val settings = baseSettings.copy(
            lunchStartHour = 12,
            lunchStartMinute = 0,
            lunchEndHour = 12,
            lunchEndMinute = 0,
            morningBreakMinutes = 0,
            afternoonBreakMinutes = 0,
            defaultBreakMinutes = 0
        )
        val shift = SalaryCalculator.calculateShift(
            millis("2026-12-08", 9, 0),
            millis("2026-12-08", 18, 0),
            false, 0, settings, 0
        )
        assertEquals(9.0, shift.totalWorkedHours, 0.0001)
    }

    @Test
    fun c6_respectsEditedBreakMinutesWhenUseBreakWindowTrue() {
        val record = WorkRecord(
            id = "edited",
            rawStartEpochMillis = millis("2026-12-08", 8, 30),
            recognizedStartEpochMillis = millis("2026-12-08", 8, 30),
            endEpochMillis = millis("2026-12-08", 17, 30),
            isHoliday = false,
            breakMinutes = 30,
            scheduledBreakMinutes = 90
        )
        val shift = SalaryCalculator.calculateRecordShift(record, baseSettings)
        assertEquals(8.5, shift.totalWorkedHours, 0.0001)
    }

    @Test
    fun h8_midnightSpanningLunchWindowDayOffsetMinusOne() {
        val settings = baseSettings.copy(
            lunchStartHour = 23,
            lunchStartMinute = 30,
            lunchEndHour = 0,
            lunchEndMinute = 30,
            morningBreakMinutes = 0,
            afternoonBreakMinutes = 0,
            defaultBreakMinutes = 60
        )
        val shift = SalaryCalculator.calculateShift(
            millis("2026-12-09", 0, 0),
            millis("2026-12-09", 2, 0),
            false, 60, settings, 60
        )
        assertEquals(1.5, shift.totalWorkedHours, 0.0001)
    }

    @Test
    fun c8_halfDayLeaveReflectsActualShiftAndOvertime() {
        val settings = baseSettings.copy(useBreakWindow = false, regularHoursPerDay = 8.0, defaultBreakMinutes = 60)
        val record = WorkRecord(
            id = "half-am",
            rawStartEpochMillis = millis("2026-12-08", 13, 0),
            recognizedStartEpochMillis = millis("2026-12-08", 13, 0),
            endEpochMillis = millis("2026-12-08", 18, 30),
            isHoliday = false,
            breakMinutes = 0,
            scheduledBreakMinutes = 0,
            leaveType = "half_am"
        )
        val shift = SalaryCalculator.calculateRecordShift(record, settings)
        assertEquals(9.5, shift.totalWorkedHours, 0.0001)
        assertEquals(8.0, shift.regularHours, 0.0001)
        assertEquals(1.5, shift.weekdayOvertimeHours, 0.0001)
        assertTrue(shift.overtimePay > 0L)
    }

    @Test
    fun c9_hourlyOnlyCalculatesDeductionsAndClampsOverDeduction() {
        val settings = SalarySettings(
            isConfigured = true,
            baseSalary = 0,
            hourlyWage = 15_000.0,
            useAutoInsurance = false,
            useSimplifiedTaxTable = false,
            manualHealthInsurance = 5_000_000,
            manualNationalPension = 5_000_000,
            employmentInsuranceRate = 0.009
        )
        val record = WorkRecord(
            id = "r1",
            rawStartEpochMillis = millis("2026-12-08", 9, 0),
            recognizedStartEpochMillis = millis("2026-12-08", 9, 0),
            endEpochMillis = millis("2026-12-08", 18, 0),
            isHoliday = false,
            breakMinutes = 60,
            scheduledBreakMinutes = 60
        )
        val period = SalaryCalculator.getBillingPeriod(LocalDate.parse("2026-12-08"), settings.periodStartDay)
        val summary = SalaryCalculator.calculatePeriodSummary(listOf(record), period, settings)
        assertEquals(120_000L, summary.grossPay)
        assertTrue(summary.netPay >= 0L)
        assertTrue(summary.totalDeduction <= summary.grossPay)
    }

    @Test
    fun h6_earlyWindowLiveRateMatchesMarginalRegularRate() {
        val settings = baseSettings.copy(
            useBreakWindow = false,
            regularStartHour = 8,
            regularStartMinute = 0,
            earlyDeadlineHour = 7,
            earlyDeadlineMinute = 30,
            overtimeMultiplier = 1.5,
            hourlyWage = 36_000.0
        )
        val live = SalaryCalculator.calculateLiveEarnings(
            millis("2026-12-08", 7, 0),
            millis("2026-12-08", 7, 10),
            false,
            settings
        )
        assertEquals(10.0, live.perSecRate, 0.01)
    }

    @Test
    fun h7_clampsEarlyDeadlineBelowRegularStart() {
        val settings = baseSettings.copy(
            regularStartHour = 9,
            regularStartMinute = 0,
            earlyDeadlineHour = 9,
            earlyDeadlineMinute = 30
        )
        val raw = millis("2026-12-08", 9, 0)
        assertEquals(raw, SalaryCalculator.snapClockInMillis(raw, settings, false))
    }

    @Test
    fun h8_nonTaxableBonusExcludedFromPaySnapshotRatio() {
        val settings = SalarySettings(
            isConfigured = true,
            hourlyWage = 10_000.0,
            baseSalary = 2_000_000,
            defaultBreakMinutes = 60,
            useBreakWindow = false,
            useAutoInsurance = false,
            useSimplifiedTaxTable = false,
            employmentInsuranceRate = 0.1
        )
        val record = WorkRecord(
            id = "w1",
            rawStartEpochMillis = millis("2026-12-08", 9, 0),
            recognizedStartEpochMillis = millis("2026-12-08", 9, 0),
            endEpochMillis = millis("2026-12-08", 18, 0),
            isHoliday = false,
            breakMinutes = 60,
            scheduledBreakMinutes = 60
        )
        val now = millis("2026-12-08", 19, 0)
        val period = SalaryCalculator.getBillingPeriod(LocalDate.parse("2026-12-08"), settings.periodStartDay)
        val withoutBonus = PaySnapshot.forPeriod(listOf(record), period, settings, emptyList(), now)
        val withBonus = PaySnapshot.forPeriod(
            listOf(record), period, settings,
            listOf(PeriodAdjustment(id = "b1", periodKey = period.key, label = "식대", amount = 100_000, isTaxable = false)),
            now
        )
        assertEquals(100_000L, withBonus.gross - withoutBonus.gross)
        assertEquals(100_000L, withBonus.net - withoutBonus.net)
    }
}
