package com.salarycalc.app.data

import java.time.LocalDate
import java.util.UUID

/**
 * 사용자 급여 및 근무 기준 설정값 (배포용 기본값은 개인 수치 없이 0원으로 시작)
 * - 앱 내 '근로계약서 + 직전 명세서 자동 산출 마법사' 또는 '급여 설정' 탭에서 직접 입력
 * - 소득세는 기본 2026년 국세청 근로소득 간이세액표(80% / 100% / 120% + 명세서 정밀 보정) 지원
 */
data class SalarySettings(
    val isConfigured: Boolean = false,
    val annualSalary: Long = 0L,
    val annualDivisor: Int = 12,
    val periodStartDay: Int = 16,
    val baseSalary: Long = 0L,
    val preservationAllowance: Long = 0L,
    val hourlyWage: Double = 0.0,
    val nonTaxableMonthly: Long = 0L,
    val regularStartHour: Int = 8,
    val regularStartMinute: Int = 30,
    val earlyDeadlineHour: Int = 7,
    val earlyDeadlineMinute: Int = 30,
    val regularHoursPerDay: Double = 8.0,
    val defaultBreakMinutes: Int = 60,
    val morningBreakMinutes: Int = 0,
    val afternoonBreakMinutes: Int = 0,
    val useBreakWindow: Boolean = false,
    val lunchStartHour: Int = 12,
    val lunchStartMinute: Int = 0,
    val lunchEndHour: Int = 13,
    val lunchEndMinute: Int = 0,
    val accentColor: String = "#34d399",
    val secondaryTextColor: String = "#a3a9b5",
    val workingDaysPerMonthForDailyView: Int = 21,
    val enableClockInSnap: Boolean = true,
    val clockInUnitMinutes: Int = 30,
    val clockOutUnitMinutes: Int = 15,
    val clockOutRangeMinutes: Int = 30,
    val promptOnManualClockOut: Boolean = true,
    val overtimeMultiplier: Double = 1.5,
    val holidayMultiplier: Double = 1.5,
    val holidayOvertimeMultiplier: Double = 2.0,
    val nightAddMultiplier: Double = 0.5,
    val nightStartHour: Int = 22,
    val nightEndHour: Int = 6,
    val useSimplifiedTaxTable: Boolean = true,
    val dependentsCount: Int = 1,
    val children8to20Count: Int = 0,
    val taxWithholdingPercent: Int = 100,
    val taxCalibrationFactor: Double = 1.0,
    val useAutoInsurance: Boolean = true,
    val healthInsuranceBase: Long = 0L,
    val healthInsuranceLongTerm: Long = 0L,
    val nationalPension: Long = 0L,
    val unionFee: Long = 0L,
    val employmentInsuranceRate: Double = 0.009,
    val incomeTaxRate: Double = 0.0
) {
    val fixedBaseTotal: Long
        get() = baseSalary + preservationAllowance

    // 하루 기본 근무시간은 점심 휴게 60분을 기준으로 입력합니다.
    fun regularHours(scheduledBreakMinutes: Int = defaultBreakMinutes): Double =
        (regularHoursPerDay + (60.0 - scheduledBreakMinutes) / 60.0).coerceAtLeast(0.0)
}

data class PayslipCalibrationInput(
    val annualSalary: Long = 0L,
    val annualDivisor: Int = 12,
    val grossPay: Long = 0L,
    val totalDeduction: Long = 0L,
    val baseSalary: Long = 0L,
    val preservationAllowance: Long = 0L,
    val overtimePay: Long = 0L,
    val overtimeHours: Double = 0.0,
    val nightHours: Double = 0.0,
    val holidayHours: Double = 0.0,
    val holidayOvertimeHours: Double = 0.0,
    val incomeTax: Long = 0L,
    val localIncomeTax: Long = 0L,
    val dependentsCount: Int = 1,
    val children8to20Count: Int = 0,
    val healthInsuranceBase: Long = 0L,
    val healthInsuranceLongTerm: Long = 0L,
    val nationalPension: Long = 0L,
    val employmentInsurance: Long = 0L,
    val unionFee: Long = 0L,
    val nonTaxableMonthly: Long = 0L,
    val holidayPay: Long = 0L,
    val nightPay: Long = 0L
)

data class PayslipCalibrationResult(
    val derivedSettings: SalarySettings,
    val contractMonthlyBase: Long,
    val payslipFixedBase: Long,
    val contractVsPayslipDiff: Long,
    val grossCheckDiff: Long,
    val deductionCheckDiff: Long,
    val weightedExtraHours: Double,
    val derivedHourlyWage: Double,
    val usedOvertimeReverseCalc: Boolean,
    val matchedWithholdingPercent: Int,
    val taxCalibrationFactor: Double,
    val detectedEmploymentRate: Double,
    val payslipActualNetPay: Long,
    val simulatedLastMonthGross: Long,
    val simulatedLastMonthDeduction: Long,
    val simulatedLastMonthNetPay: Long,
    val simulatedNetPayDiff: Long,
    val zeroOvertimeNetPay: Long,
    val halfMonthBonusNetPay: Long,
    val warnings: List<String>
)

data class PeriodAdjustment(
    val id: String = UUID.randomUUID().toString(),
    val periodKey: String,
    val label: String,
    val amount: Long,
    val isTaxable: Boolean = true
)

data class LiveEarningsSnapshot(
    val isPendingStart: Boolean,
    val totalLiveWon: Long,
    val baseAccrued: Long,
    val extraAccrued: Long,
    val perSecRate: Double,
    val currentMultiplier: Double,
    val isNightNow: Boolean,
    val isOnBreak: Boolean = false,
    val modeLabel: String,
    val progressFraction: Float,
    val timerText: String
)

data class WorkRecord(
    val id: String = UUID.randomUUID().toString(),
    val rawStartEpochMillis: Long,
    val recognizedStartEpochMillis: Long,
    val endEpochMillis: Long,
    val isHoliday: Boolean = false,
    val breakMinutes: Int = 60,
    val memo: String = "",
    val scheduledBreakMinutes: Int? = null,
    val leaveType: String? = null
)

data class ActiveSession(
    val rawStartEpochMillis: Long,
    val recognizedStartEpochMillis: Long,
    val isHoliday: Boolean = false
)

data class ShiftBreakdown(
    val totalWorkedHours: Double,
    val regularHours: Double,
    val earlyOvertimeHours: Double,
    val weekdayOvertimeHours: Double,
    val nightHolidayHours: Double,
    val holidayHours: Double,
    val holidayOvertimeHours: Double,
    val equivalentOvertimeHours: Double,
    val overtimePay: Long,
    val holidayAndNightPay: Long,
    val scheduledRegularHours: Double
) {
    val totalExtraPay: Long
        get() = overtimePay + holidayAndNightPay
}

data class BillingPeriod(
    val startDate: LocalDate,
    val endDate: LocalDate
) {
    val key: String
        get() = startDate.toString()
}

data class DailyPaySummary(
    val date: LocalDate,
    val hasWork: Boolean,
    val totalWorkedHours: Double,
    val earlyOvertimeHours: Double,
    val weekdayOvertimeHours: Double,
    val holidayAndNightHours: Double,
    val dailyBasePay: Long,
    val extraPay: Long,
    val totalDailyPay: Long
)

data class WeeklyPaySummary(
    val weekStart: LocalDate,
    val weekEnd: LocalDate,
    val workDays: Int,
    val totalWorkedHours: Double,
    val totalOvertimeAndHolidayHours: Double,
    val weeklyBasePay: Long,
    val weeklyExtraPay: Long,
    val totalWeeklyPay: Long
)

data class PeriodSummary(
    val period: BillingPeriod,
    val workDays: Int,
    val totalWorkedHours: Double,
    val earlyOvertimeHours: Double,
    val weekdayOvertimeHours: Double,
    val nightHolidayHours: Double,
    val holidayHours: Double,
    val holidayOvertimeHours: Double,
    val equivalentOvertimeHours: Double,
    val baseSalary: Long,
    val preservationAllowance: Long,
    val overtimePay: Long,
    val holidayAndNightPay: Long,
    val totalExtraPay: Long,
    val bonusAndExtraAllowance: Long,
    val nonTaxableBonuses: Long = 0L,
    val extraDeduction: Long,
    val grossPay: Long,
    val taxableGross: Long = grossPay,
    val incomeTax: Long,
    val localIncomeTax: Long,
    val healthInsuranceBase: Long,
    val healthInsuranceLongTerm: Long,
    val nationalPension: Long,
    val employmentInsurance: Long,
    val unionFee: Long,
    val totalDeduction: Long,
    val netPay: Long
)
