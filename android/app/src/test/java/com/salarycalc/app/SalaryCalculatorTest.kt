package com.salarycalc.app

import com.salarycalc.app.data.PayslipCalibrationInput
import com.salarycalc.app.data.PeriodAdjustment
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.data.WorkRecord
import com.salarycalc.app.domain.SalaryCalculator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.roundToLong

class SalaryCalculatorTest {

    private val zone = ZoneId.systemDefault()

    // 테스트 전용 범용 예시 설정 (실제 개인 명세서 수치 없음)
    private val sampleSettings = SalarySettings(
        isConfigured = true,
        annualSalary = 39_000_000L,
        annualDivisor = 13,
        baseSalary = 3_000_000L,
        preservationAllowance = 0L,
        hourlyWage = 14_354.07,
        useSimplifiedTaxTable = true,
        dependentsCount = 1,
        taxWithholdingPercent = 100,
        useAutoInsurance = true
    )

    private fun millis(date: LocalDate, hour: Int, minute: Int): Long {
        return LocalDateTime.of(date, LocalTime.of(hour, minute))
            .atZone(zone).toInstant().toEpochMilli()
    }

    private fun snapTime(h: Int, m: Int): LocalTime {
        val raw = millis(LocalDate.of(2026, 12, 2), h, m)
        val snapped = SalaryCalculator.snapClockInMillis(raw, false, sampleSettings)
        return Instant.ofEpochMilli(snapped).atZone(zone).toLocalTime()
    }

    @Test
    fun testDefaultSettingsContainNoPersonalSalaryData() {
        val defaults = SalarySettings()
        assertFalse(defaults.isConfigured)
        assertEquals(0L, defaults.annualSalary)
        assertEquals(0L, defaults.baseSalary)
        assertEquals(0L, defaults.preservationAllowance)
        assertEquals(0.0, defaults.hourlyWage, 0.0001)
        assertEquals(0L, defaults.healthInsuranceBase)
        assertEquals(0L, defaults.nationalPension)
        assertEquals(1.0, defaults.taxCalibrationFactor, 0.0001)
        assertTrue(defaults.useSimplifiedTaxTable)
        assertTrue(defaults.useAutoInsurance)
    }

    @Test
    fun testEarlyArrivalSnapRules() {
        assertEquals(LocalTime.of(8, 30), snapTime(7, 31))
        assertEquals(LocalTime.of(8, 30), snapTime(8, 5))
        assertEquals(LocalTime.of(8, 30), snapTime(8, 25))
        assertEquals(LocalTime.of(8, 30), snapTime(8, 30))

        assertEquals(LocalTime.of(7, 30), snapTime(7, 1))
        assertEquals(LocalTime.of(7, 30), snapTime(7, 5))
        assertEquals(LocalTime.of(7, 30), snapTime(7, 30))

        assertEquals(LocalTime.of(7, 0), snapTime(6, 40))
        assertEquals(LocalTime.of(6, 30), snapTime(6, 10))
    }

    @Test
    fun testWeekdayOvertimeAndNightStackingWithoutDinnerBreak() {
        val day = LocalDate.of(2026, 12, 2)
        val r = SalaryCalculator.calculateShift(
            millis(day, 7, 30),
            millis(day, 23, 30),
            false,
            60,
            sampleSettings
        )

        assertEquals(15.0, r.totalWorkedHours, 0.01)
        assertEquals(8.0, r.regularHours, 0.01)
        assertEquals(1.0, r.earlyOvertimeHours, 0.01)
        assertEquals(6.0, r.weekdayOvertimeHours, 0.01)
        assertEquals(1.5, r.nightHolidayHours, 0.01)

        val expectedOt = (7.0 * sampleSettings.hourlyWage * 1.5).roundToLong()
        val expectedNight = (1.5 * sampleSettings.hourlyWage * 0.5).roundToLong()
        assertEquals(expectedOt, r.overtimePay)
        assertEquals(expectedNight, r.holidayAndNightPay)
    }

    @Test
    fun testHolidayOvertimeAndNightStackingUpTo2_5x() {
        val day = LocalDate.of(2026, 12, 5)
        val r = SalaryCalculator.calculateShift(
            millis(day, 8, 30),
            millis(day, 23, 30),
            true,
            60,
            sampleSettings
        )

        assertEquals(14.0, r.totalWorkedHours, 0.01)
        assertEquals(8.0, r.holidayHours, 0.01)
        assertEquals(6.0, r.holidayOvertimeHours, 0.01)
        assertEquals(1.5, r.nightHolidayHours, 0.01)

        val expected = (
            8.0 * sampleSettings.hourlyWage * 1.5 +
            6.0 * sampleSettings.hourlyWage * 2.0 +
            1.5 * sampleSettings.hourlyWage * 0.5
        ).roundToLong()
        assertEquals(0L, r.overtimePay)
        assertEquals(expected, r.holidayAndNightPay)
    }

    @Test
    fun testShortShiftBreakExceptions() {
        val day = LocalDate.of(2026, 12, 2)
        assertEquals(3.0, SalaryCalculator.calculateShift(millis(day, 8, 30), millis(day, 11, 30), false, 60, sampleSettings).totalWorkedHours, 0.01)
        assertEquals(5.5, SalaryCalculator.calculateShift(millis(day, 8, 30), millis(day, 14, 30), false, 60, sampleSettings).totalWorkedHours, 0.01)
        assertEquals(8.0, SalaryCalculator.calculateShift(millis(day, 8, 30), millis(day, 17, 30), false, 60, sampleSettings).totalWorkedHours, 0.01)
    }

    @Test
    fun testPaidHoursAndOvertimeFollowSavedBreakSchedule() {
        val settings = sampleSettings.copy(hourlyWage = 10_000.0, defaultBreakMinutes = 90)
        val day = LocalDate.of(2026, 12, 2)
        val start = millis(day, 8, 30)
        val end = millis(day, 18, 30)
        val record = WorkRecord(
            rawStartEpochMillis = start,
            recognizedStartEpochMillis = start,
            endEpochMillis = end,
            breakMinutes = 90,
            scheduledBreakMinutes = 90
        )
        val shift = SalaryCalculator.calculateRecordShift(record, settings)
        assertEquals(8.5, shift.totalWorkedHours, 0.001)
        assertEquals(7.5, shift.regularHours, 0.001)
        assertEquals(1.0, shift.weekdayOvertimeHours, 0.001)
        assertEquals(15_000L, shift.overtimePay)
        val edited = SalaryCalculator.calculateRecordShift(record.copy(breakMinutes = 120), settings)
        assertEquals(0.5, edited.weekdayOvertimeHours, 0.001)
        val old = SalaryCalculator.calculateRecordShift(record.copy(breakMinutes = 60, scheduledBreakMinutes = null), settings)
        assertEquals(8.0, old.regularHours, 0.001)
        val daily = SalaryCalculator.calculateDailySummary(day, listOf(record), settings)
        val live = SalaryCalculator.calculateLiveEarnings(start, end, false, settings)
        assertEquals(75_000L, daily.dailyBasePay)
        assertEquals(90_000L, daily.totalDailyPay)
        assertEquals(daily.totalDailyPay, live.totalLiveWon)
        assertEquals(1.0, live.progressFraction.toDouble(), 0.001)
    }

    @Test
    fun testAnnualSalaryDerivation12And13DivisorsAndReverseHourly() {
        val (m12, h12) = SalaryCalculator.deriveFromAnnualSalary(36_000_000L, 12)
        assertEquals(3_000_000L, m12)
        assertEquals(14_354.07, h12, 0.01)

        val (m13, _) = SalaryCalculator.deriveFromAnnualSalary(39_000_000L, 13)
        assertEquals(3_000_000L, m13)

        val reversed = SalaryCalculator.reverseCalculateHourlyWage(300_000L, 20.0, 1.5)
        assertEquals(10_000.0, reversed, 0.01)
    }

    @Test
    fun testNtsSimplifiedIncomeTaxBracketsAndOptions() {
        assertEquals(230_670L, SalaryCalculator.calculateNtsSimplifiedIncomeTax(4_265_000L, 1, 0, 100))
        assertEquals(202_460L, SalaryCalculator.calculateNtsSimplifiedIncomeTax(4_265_000L, 2, 0, 100))
        assertEquals(141_380L, SalaryCalculator.calculateNtsSimplifiedIncomeTax(4_265_000L, 3, 0, 100))

        val base100 = SalaryCalculator.calculateNtsSimplifiedIncomeTax(3_400_000L, 1, 0, 100)
        val rate80 = SalaryCalculator.calculateNtsSimplifiedIncomeTax(3_400_000L, 1, 0, 80)
        val rate120 = SalaryCalculator.calculateNtsSimplifiedIncomeTax(3_400_000L, 1, 0, 120)
        assertTrue(base100 in 110_000L..120_000L)
        assertTrue(rate80 < base100 && base100 < rate120)

        val withChild = SalaryCalculator.calculateNtsSimplifiedIncomeTax(4_265_000L, 3, 1, 100)
        assertEquals(SalaryCalculator.floorToTen((141_380L - 20_830L).toDouble()), withChild)
    }

    @Test
    fun testContractAndPayslipWizardWeightedReverseHourlyAndZeroDiffVerification() {
        // 범용 가상 예시: 연봉 3,900만원 (÷13 = 월 300만원 = 기준급 225만 + 보전수당 75만)
        // 연장 20h(×1.5=30) + 야간 4h(×0.5=2) + 휴일 8h(×1.5=12) + 휴일연장 2h(×2.0=4) = 환산 48.0h
        // 통상시급 12,000원 -> 연장수당 576,000원, 지급총액 3,576,000원
        val expectedTax100 = SalaryCalculator.calculateNtsSimplifiedIncomeTax(3_576_000L, 1, 0, 100)
        val expectedLocal = SalaryCalculator.floorToTen(expectedTax100 * 0.1)
        val expectedEmp = SalaryCalculator.floorToTen(3_576_000L * 0.009)
        val totalDed = expectedTax100 + expectedLocal + 110_000L + 14_000L + 135_000L + expectedEmp + 5_000L

        val input = PayslipCalibrationInput(
            annualSalary = 39_000_000L,
            annualDivisor = 13,
            grossPay = 3_576_000L,
            totalDeduction = totalDed,
            baseSalary = 2_250_000L,
            preservationAllowance = 750_000L,
            overtimePay = 576_000L,
            overtimeHours = 20.0,
            nightHours = 4.0,
            holidayHours = 8.0,
            holidayOvertimeHours = 2.0,
            incomeTax = expectedTax100,
            localIncomeTax = expectedLocal,
            dependentsCount = 1,
            children8to20Count = 0,
            healthInsuranceBase = 110_000L,
            healthInsuranceLongTerm = 14_000L,
            nationalPension = 135_000L,
            employmentInsurance = expectedEmp,
            unionFee = 5_000L
        )

        val res = SalaryCalculator.calibrateFromContractAndPayslip(input)

        assertEquals(3_000_000L, res.contractMonthlyBase)
        assertEquals(3_000_000L, res.payslipFixedBase)
        assertEquals(0L, res.contractVsPayslipDiff)
        assertEquals(48.0, res.weightedExtraHours, 0.001)
        assertEquals(12_000.0, res.derivedHourlyWage, 0.01)
        assertTrue(res.usedOvertimeReverseCalc)
        assertEquals(100, res.matchedWithholdingPercent)
        assertEquals(1.0, res.taxCalibrationFactor, 0.0001)
        assertEquals(0L, res.simulatedNetPayDiff)
        assertTrue(res.zeroOvertimeNetPay < res.simulatedLastMonthNetPay)
        assertTrue(res.halfMonthBonusNetPay > res.zeroOvertimeNetPay)
        assertTrue(res.warnings.isEmpty())
    }

    @Test
    fun testWizardItemizedAllowancesMatchLegacyCombinedPay() {
        val split = PayslipCalibrationInput(
            baseSalary = 2_090_000L, preservationAllowance = 410_000L, grossPay = 2_800_000L,
            overtimePay = 216_000L, holidayPay = 72_000L, nightPay = 12_000L,
            overtimeHours = 12.0, holidayHours = 4.0, nightHours = 2.0
        )
        val combined = split.copy(overtimePay = 300_000L, holidayPay = 0L, nightPay = 0L)
        val result = SalaryCalculator.calibrateFromContractAndPayslip(split)
        assertEquals(SalaryCalculator.calibrateFromContractAndPayslip(combined), result)
        assertTrue(result.usedOvertimeReverseCalc)
        assertEquals(12_000.0, result.derivedHourlyWage, 0.0001)
        assertEquals(0L, result.grossCheckDiff)
        assertEquals(
            SalaryCalculator.calibrateFromContractAndPayslip(combined.copy(grossPay = 0L)),
            SalaryCalculator.calibrateFromContractAndPayslip(split.copy(grossPay = 0L))
        )
        assertEquals(2_500_000L, SalaryCalculator.calibrateFromContractAndPayslip(
            split.copy(baseSalary = 0L, preservationAllowance = 0L)
        ).payslipFixedBase)
        for (single in listOf(
            PayslipCalibrationInput(holidayPay = 72_000L, holidayHours = 4.0),
            PayslipCalibrationInput(nightPay = 12_000L, nightHours = 2.0)
        )) {
            val singleResult = SalaryCalculator.calibrateFromContractAndPayslip(single)
            assertTrue(singleResult.usedOvertimeReverseCalc)
            assertEquals(12_000.0, singleResult.derivedHourlyWage, 0.0001)
        }
    }

    @Test
    fun testWizardHourlyFallbackIncludesPreservationAllowance() {
        val input = PayslipCalibrationInput(baseSalary = 2_090_000L, preservationAllowance = 410_000L)
        val cases = listOf(
            input to 11_961.72,
            input.copy(nonTaxableMonthly = 200_000L) to 11_004.78,
            input.copy(overtimePay = 120_000L) to 11_961.72,
            input.copy(overtimeHours = 10.0) to 11_961.72,
            input.copy(preservationAllowance = 0L) to 10_000.0,
            input.copy(baseSalary = 0L) to 1_961.72,
            input.copy(baseSalary = 0L, nonTaxableMonthly = 420_000L) to 0.0
        )
        for ((example, expected) in cases) {
            val res = SalaryCalculator.calibrateFromContractAndPayslip(example)
            assertTrue(!res.usedOvertimeReverseCalc)
            assertEquals(example.baseSalary + example.preservationAllowance, res.payslipFixedBase)
            assertEquals(expected, res.derivedHourlyWage, 0.0001)
            assertEquals(expected, res.derivedSettings.hourlyWage, 0.0001)
        }
    }

    @Test
    fun testWizardTaxCalibrationAndMismatchWarnings() {
        // 원천징수 120% 근처 + 회사 미세 보정이 필요한 경우와 계약서-명세서 차액 경고 확인
        val base120 = SalaryCalculator.calculateNtsSimplifiedIncomeTax(4_000_000L, 1, 0, 120)
        val customTax = SalaryCalculator.floorToTen(base120 * 0.95)
        val customLocal = SalaryCalculator.floorToTen(customTax * 0.1)
        val emp = SalaryCalculator.floorToTen(4_000_000L * 0.009)
        val totalDed = customTax + customLocal + 140_000L + 18_000L + 180_000L + emp

        val input = PayslipCalibrationInput(
            annualSalary = 40_000_000L,
            annualDivisor = 12, // 월 3,333,333원 vs 명세서 3,200,000원 -> 차액 경고
            grossPay = 4_000_000L,
            totalDeduction = totalDed,
            baseSalary = 3_200_000L,
            preservationAllowance = 0L,
            overtimePay = 800_000L,
            overtimeHours = 40.0,
            incomeTax = customTax,
            localIncomeTax = customLocal,
            dependentsCount = 1,
            healthInsuranceBase = 140_000L,
            healthInsuranceLongTerm = 18_000L,
            nationalPension = 180_000L,
            employmentInsurance = emp
        )

        val res = SalaryCalculator.calibrateFromContractAndPayslip(input)
        assertEquals(120, res.matchedWithholdingPercent)
        assertTrue(res.taxCalibrationFactor in 0.93..0.97)
        assertTrue(abs(res.simulatedNetPayDiff) <= 20L)
        assertTrue(res.warnings.isNotEmpty())
    }

    @Test
    fun testPeriodSummaryWithHolidayHalfMonthBonusAndAutoInsurance() {
        val period = SalaryCalculator.getBillingPeriod(LocalDate.of(2026, 12, 2), 16, 0)
        val bonus = PeriodAdjustment(
            periodKey = period.key,
            label = "명절 상여 (0.5개월)",
            amount = 1_500_000L,
            isTaxable = true
        )
        val normalSummary = SalaryCalculator.calculatePeriodSummary(emptyList(), period, sampleSettings)
        val bonusSummary = SalaryCalculator.calculatePeriodSummary(emptyList(), period, sampleSettings, adjustments = listOf(bonus))

        assertEquals(3_000_000L, normalSummary.grossPay)
        assertEquals(4_500_000L, bonusSummary.grossPay)
        assertEquals(1_500_000L, bonusSummary.bonusAndExtraAllowance)
        assertTrue(bonusSummary.incomeTax > normalSummary.incomeTax)
        assertTrue(bonusSummary.netPay > normalSummary.netPay)
    }

    @Test
    fun testLiveTickerNoReversalAndOptionADailyWeeklyBase() {
        val day = LocalDate.of(2026, 11, 30)
        val start = millis(day, 8, 30)

        val t1 = SalaryCalculator.calculateLiveEarnings(start, millis(day, 10, 0), false, sampleSettings)
        val t2 = SalaryCalculator.calculateLiveEarnings(start, millis(day, 19, 0), false, sampleSettings)
        val t3 = SalaryCalculator.calculateLiveEarnings(start, millis(day, 22, 30), false, sampleSettings)
        val t4 = SalaryCalculator.calculateLiveEarnings(start, millis(day, 22, 30), true, sampleSettings)

        assertTrue(t1.perSecRate < t2.perSecRate && t2.perSecRate < t3.perSecRate && t3.perSecRate < t4.perSecRate)

        val records = listOf(
            WorkRecord(rawStartEpochMillis = start, recognizedStartEpochMillis = start, endEpochMillis = millis(day, 17, 30))
        )
        val daily = SalaryCalculator.calculateDailySummary(day, records, sampleSettings)
        val weekly = SalaryCalculator.calculateWeeklySummary(day, records, sampleSettings)
        val expectedBase = (sampleSettings.hourlyWage * 8.0).roundToLong()
        assertEquals(expectedBase, daily.dailyBasePay)
        assertEquals(expectedBase, weekly.weeklyBasePay)
    }

    @Test
    fun testExitQuarterHourOptions() {
        val day = LocalDate.of(2026, 12, 2)

        // 20:19 이탈 -> 20:00 / 20:15
        val (a1, a2) = SalaryCalculator.computeExitQuarterOptions(millis(day, 20, 19))
        assertEquals(LocalTime.of(20, 0), Instant.ofEpochMilli(a1).atZone(zone).toLocalTime())
        assertEquals(LocalTime.of(20, 15), Instant.ofEpochMilli(a2).atZone(zone).toLocalTime())

        // 20:03 이탈 -> 19:45 / 20:00
        val (b1, b2) = SalaryCalculator.computeExitQuarterOptions(millis(day, 20, 3))
        assertEquals(LocalTime.of(19, 45), Instant.ofEpochMilli(b1).atZone(zone).toLocalTime())
        assertEquals(LocalTime.of(20, 0), Instant.ofEpochMilli(b2).atZone(zone).toLocalTime())

        // 00:08 이탈 (야간 퇴근) -> 전날 23:45 / 오늘 00:00
        val (c1, c2) = SalaryCalculator.computeExitQuarterOptions(millis(day, 0, 8))
        val c1Zdt = Instant.ofEpochMilli(c1).atZone(zone)
        val c2Zdt = Instant.ofEpochMilli(c2).atZone(zone)
        assertEquals(day.minusDays(1), c1Zdt.toLocalDate())
        assertEquals(LocalTime.of(23, 45), c1Zdt.toLocalTime())
        assertEquals(day, c2Zdt.toLocalDate())
        assertEquals(LocalTime.of(0, 0), c2Zdt.toLocalTime())

        // 30분 단위 설정 시 20:19 이탈 -> 19:30 / 20:00
        val (d1, d2) = SalaryCalculator.computeExitQuarterOptions(millis(day, 20, 19), 30)
        assertEquals(LocalTime.of(19, 30), Instant.ofEpochMilli(d1).atZone(zone).toLocalTime())
        assertEquals(LocalTime.of(20, 0), Instant.ofEpochMilli(d2).atZone(zone).toLocalTime())
    }

    @Test
    fun testSnapClockInWithCustomUnits() {
        val day = LocalDate.of(2026, 12, 2)
        // 30분 단위: 07:05 -> 07:30
        val s30 = SalaryCalculator.snapClockInWithUnit(millis(day, 7, 5), false, sampleSettings, 30)
        assertEquals(LocalTime.of(7, 30), Instant.ofEpochMilli(s30).atZone(zone).toLocalTime())

        // 15분 단위: 07:05 -> 07:15, 07:16 -> 07:30
        val s15a = SalaryCalculator.snapClockInWithUnit(millis(day, 7, 5), false, sampleSettings, 15)
        val s15b = SalaryCalculator.snapClockInWithUnit(millis(day, 7, 16), false, sampleSettings, 15)
        assertEquals(LocalTime.of(7, 15), Instant.ofEpochMilli(s15a).atZone(zone).toLocalTime())
        assertEquals(LocalTime.of(7, 30), Instant.ofEpochMilli(s15b).atZone(zone).toLocalTime())
    }
}
