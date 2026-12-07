package com.salarycalc.app.domain

import com.salarycalc.app.data.BillingPeriod
import com.salarycalc.app.data.DailyPaySummary
import com.salarycalc.app.data.LiveEarningsSnapshot
import com.salarycalc.app.data.PayslipCalibrationInput
import com.salarycalc.app.data.PayslipCalibrationResult
import com.salarycalc.app.data.PeriodAdjustment
import com.salarycalc.app.data.PeriodSummary
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.data.ShiftBreakdown
import com.salarycalc.app.data.WeeklyPaySummary
import com.salarycalc.app.data.WorkRecord
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round
import kotlin.math.roundToLong

object SalaryCalculator {

    private val zoneId: ZoneId = ZoneId.systemDefault()

    fun isWeekend(date: LocalDate): Boolean {
        return date.dayOfWeek == DayOfWeek.SATURDAY || date.dayOfWeek == DayOfWeek.SUNDAY
    }

    /**
     * 기본연봉과 분할 기준(12/13/14/16개월 등)으로부터 월 고정급과 표준 통상시급(209시간 기준)을 산출
     */
    fun deriveFromAnnualSalary(
        annualSalary: Long,
        divisor: Int,
        nonTaxableMonthly: Long = 0L
    ): Pair<Long, Double> {
        val safeDiv = divisor.coerceIn(1, 24)
        val monthlyBase = if (annualSalary > 0L) round(annualSalary.toDouble() / safeDiv).toLong() else 0L
        val hourlyBase = max(0L, monthlyBase - nonTaxableMonthly)
        val hourly = if (hourlyBase > 0L) round((hourlyBase / 209.0) * 100.0) / 100.0 else 0.0
        return monthlyBase to hourly
    }

    /**
     * 명세서의 연장수당 금액과 연장시간으로 통상시급(1.0배)을 역산
     */
    fun reverseCalculateHourlyWage(
        overtimePayWon: Long,
        overtimeHours: Double,
        multiplier: Double = 1.5
    ): Double {
        if (overtimePayWon <= 0L || overtimeHours <= 0.0 || multiplier <= 0.0) return 0.0
        val raw = overtimePayWon.toDouble() / overtimeHours / multiplier
        return round(raw * 100.0) / 100.0
    }

    /**
     * 2026년 국세청 근로소득 간이세액표 (소득세법 시행령 별표 2) 기반 월 근로소득세 계산
     * - calibrationFactor: 직전 명세서 교차 검산 시 회사별 미세 차이를 보정하는 배율 (기본 1.0)
     */
    fun calculateNtsSimplifiedIncomeTax(
        monthlyTaxableWon: Long,
        dependentsCount: Int = 1,
        children8to20Count: Int = 0,
        withholdingPercent: Int = 100,
        calibrationFactor: Double = 1.0
    ): Long {
        if (monthlyTaxableWon < 1_060_000L) return 0L

        val deps = dependentsCount.coerceIn(1, 11)
        val children = children8to20Count.coerceAtLeast(0)
        val pct = withholdingPercent.coerceIn(80, 120)
        val cal = calibrationFactor.coerceIn(0.5, 1.5)

        val midMonthly: Double = when {
            monthlyTaxableWon < 1_500_000L -> ((monthlyTaxableWon / 5_000L) * 5_000L + 2_500L).toDouble()
            monthlyTaxableWon < 3_000_000L -> ((monthlyTaxableWon / 10_000L) * 10_000L + 5_000L).toDouble()
            monthlyTaxableWon < 10_000_000L -> ((monthlyTaxableWon / 20_000L) * 20_000L + 10_000L).toDouble()
            else -> monthlyTaxableWon.toDouble()
        }
        val annual = midMonthly * 12.0

        val earnedDedRaw = when {
            annual <= 5_000_000.0 -> annual * 0.70
            annual <= 15_000_000.0 -> 3_500_000.0 + (annual - 5_000_000.0) * 0.40
            annual <= 45_000_000.0 -> 7_500_000.0 + (annual - 15_000_000.0) * 0.15
            annual <= 100_000_000.0 -> 12_000_000.0 + (annual - 45_000_000.0) * 0.05
            else -> 14_750_000.0 + (annual - 100_000_000.0) * 0.02
        }
        val earnedDed = min(earnedDedRaw, 20_000_000.0)
        val earnedIncome = annual - earnedDed

        val basicDed = deps * 1_500_000.0

        val pensionBase = midMonthly.coerceIn(390_000.0, 6_170_000.0)
        val pensionDed = floor((pensionBase * 0.045) / 10.0) * 10.0 * 12.0

        val over40m = max(0.0, annual - 40_000_000.0)
        val specialDed = when {
            annual <= 30_000_000.0 -> when (deps) {
                1 -> 3_100_000.0 + annual * 0.04
                2 -> 3_600_000.0 + annual * 0.04
                else -> 5_000_000.0 + annual * 0.07
            }
            annual <= 45_000_000.0 -> {
                val over30m = annual - 30_000_000.0
                when (deps) {
                    1 -> 3_100_000.0 + annual * 0.04 - over30m * 0.05
                    2 -> 3_600_000.0 + annual * 0.04 - over30m * 0.05
                    else -> 5_000_000.0 + annual * 0.07 - over30m * 0.05 + over40m * 0.04
                }
            }
            annual <= 70_000_000.0 -> when (deps) {
                1 -> 3_100_000.0 + annual * 0.015
                2 -> 3_600_000.0 + annual * 0.02
                else -> 5_000_000.0 + annual * 0.05 + over40m * 0.04
            }
            else -> when (deps) {
                1 -> 3_100_000.0 + annual * 0.005
                2 -> 3_600_000.0 + annual * 0.01
                else -> 5_000_000.0 + annual * 0.03 + over40m * 0.04
            }
        }

        val taxBase = max(0.0, earnedIncome - basicDed - pensionDed - specialDed)

        val calcTax = when {
            taxBase <= 14_000_000.0 -> taxBase * 0.06
            taxBase <= 50_000_000.0 -> 840_000.0 + (taxBase - 14_000_000.0) * 0.15
            taxBase <= 88_000_000.0 -> 6_240_000.0 + (taxBase - 50_000_000.0) * 0.24
            taxBase <= 150_000_000.0 -> 15_360_000.0 + (taxBase - 88_000_000.0) * 0.35
            taxBase <= 300_000_000.0 -> 37_060_000.0 + (taxBase - 150_000_000.0) * 0.38
            taxBase <= 500_000_000.0 -> 94_060_000.0 + (taxBase - 300_000_000.0) * 0.40
            taxBase <= 1_000_000_000.0 -> 174_060_000.0 + (taxBase - 500_000_000.0) * 0.42
            else -> 384_060_000.0 + (taxBase - 1_000_000_000.0) * 0.45
        }

        val rawCredit = if (calcTax <= 1_300_000.0) {
            calcTax * 0.55
        } else {
            715_000.0 + (calcTax - 1_300_000.0) * 0.30
        }
        val creditLimit = when {
            annual <= 33_000_000.0 -> 740_000.0
            annual <= 70_000_000.0 -> max(660_000.0, 740_000.0 - (annual - 33_000_000.0) * 0.008)
            annual <= 120_000_000.0 -> max(500_000.0, 660_000.0 - (annual - 70_000_000.0) * 0.5)
            else -> max(200_000.0, 500_000.0 - (annual - 120_000_000.0) * 0.5)
        }
        val taxCredit = min(rawCredit, creditLimit)

        var monthlyTax = max(0.0, (calcTax - taxCredit) / 12.0)

        val childDed = when {
            children <= 0 -> 0.0
            children == 1 -> 20_830.0
            children == 2 -> 45_830.0
            else -> 45_830.0 + (children - 2) * 33_330.0
        }
        monthlyTax = max(0.0, monthlyTax - childDed)
        monthlyTax *= (pct / 100.0) * cal

        return floorToTen(monthlyTax)
    }

    /**
     * 근로계약서(연봉/분할) + 직전 월급명세서(5개 블록)를 교차 역산·검산하여 맞춤 급여 프로필 산출
     */
    fun calibrateFromContractAndPayslip(
        input: PayslipCalibrationInput,
        currentSettings: SalarySettings = SalarySettings()
    ): PayslipCalibrationResult {
        val warnings = mutableListOf<String>()
        val extraPay = input.overtimePay.coerceAtLeast(0L) + input.holidayPay.coerceAtLeast(0L) + input.nightPay.coerceAtLeast(0L)
        val safeDiv = input.annualDivisor.coerceIn(1, 24)
        val contractMonthlyBase = if (input.annualSalary > 0L) {
            round(input.annualSalary.toDouble() / safeDiv).toLong()
        } else 0L

        val finalBaseSalary: Long
        val finalPreservation: Long
        when {
            input.baseSalary > 0L || input.preservationAllowance > 0L -> {
                finalBaseSalary = input.baseSalary.coerceAtLeast(0L)
                finalPreservation = input.preservationAllowance.coerceAtLeast(0L)
            }
            contractMonthlyBase > 0L -> {
                finalBaseSalary = contractMonthlyBase
                finalPreservation = 0L
            }
            input.grossPay > 0L -> {
                finalBaseSalary = max(0L, input.grossPay - extraPay)
                finalPreservation = 0L
            }
            else -> {
                finalBaseSalary = 0L
                finalPreservation = 0L
            }
        }
        val payslipFixedBase = finalBaseSalary + finalPreservation

        val contractVsPayslipDiff = if (contractMonthlyBase > 0L && payslipFixedBase > 0L) {
            payslipFixedBase - contractMonthlyBase
        } else 0L
        if (abs(contractVsPayslipDiff) >= 1_000L) {
            warnings.add("계약서 월 환산액과 명세서 고정급(기준급+보전수당) 사이에 ${abs(contractVsPayslipDiff)}원 차이가 있습니다. 분할 기준(÷12/÷13 등) 또는 추가 고정수당을 확인해 주세요.")
        }

        val grossCheckDiff = if (input.grossPay > 0L && (payslipFixedBase > 0L || extraPay > 0L)) {
            input.grossPay - (payslipFixedBase + extraPay)
        } else 0L
        if (abs(grossCheckDiff) >= 100L) {
            warnings.add("지급총액과 (기준급+보전수당+연장·휴일·야간수당) 합계가 ${abs(grossCheckDiff)}원 다릅니다. 직전 달에 일회성 수당·상여가 포함됐거나 입력 오타가 있는지 확인해 주세요.")
        }

        val sumDeductions = input.incomeTax + input.localIncomeTax +
            input.healthInsuranceBase + input.healthInsuranceLongTerm +
            input.nationalPension + input.employmentInsurance + input.unionFee
        val deductionCheckDiff = if (input.totalDeduction > 0L && sumDeductions > 0L) {
            input.totalDeduction - sumDeductions
        } else 0L
        if (abs(deductionCheckDiff) >= 100L) {
            warnings.add("공제총액과 세부 공제 합계가 ${abs(deductionCheckDiff)}원 다릅니다. 기타 회비나 공제 항목을 확인해 주세요.")
        }

        // 4개 근무시간(연장/야간/휴일/휴일연장) 가중 합산으로 통상시급 1.0배 정확 역산
        val weightedExtraHours =
            input.overtimeHours.coerceAtLeast(0.0) * currentSettings.overtimeMultiplier +
            input.nightHours.coerceAtLeast(0.0) * currentSettings.nightAddMultiplier +
            input.holidayHours.coerceAtLeast(0.0) * currentSettings.holidayMultiplier +
            input.holidayOvertimeHours.coerceAtLeast(0.0) * currentSettings.holidayOvertimeMultiplier

        val usedOvertimeReverseCalc: Boolean
        val derivedHourlyWage: Double
        if (extraPay > 0L && weightedExtraHours > 0.0) {
            derivedHourlyWage = round((extraPay.toDouble() / weightedExtraHours) * 100.0) / 100.0
            usedOvertimeReverseCalc = true
        } else {
            val baseForHourly = max(0L, payslipFixedBase - input.nonTaxableMonthly)
            derivedHourlyWage = if (baseForHourly > 0L) round((baseForHourly / 209.0) * 100.0) / 100.0 else 0.0
            usedOvertimeReverseCalc = false
        }

        val refGross = if (input.grossPay > 0L) input.grossPay else (payslipFixedBase + extraPay)
        val refTaxableGross = max(0L, refGross - input.nonTaxableMonthly)

        // 고용보험 요율 검증 (기본 0.9%, ±20원 이내면 표준 0.9% 유지)
        val detectedEmploymentRate: Double = if (input.employmentInsurance > 0L && refTaxableGross > 0L) {
            val stdEmp = floorToTen(refTaxableGross * 0.009)
            if (abs(input.employmentInsurance - stdEmp) <= 20L) {
                0.009
            } else {
                val rawRate = (input.employmentInsurance.toDouble() / refTaxableGross.toDouble()).coerceIn(0.0, 0.05)
                val rounded = round(rawRate * 100_000.0) / 100_000.0
                warnings.add("고용보험료가 표준 0.9%(${stdEmp}원)와 다릅니다. 월 비과세액이 있거나 요율이 다를 수 있어 감지된 비율(${String.format(Locale.US, "%.3f", rounded * 100)}%)로 반영했습니다.")
                rounded
            }
        } else {
            0.009
        }

        // 2026 국세청 간이세액표 80% / 100% / 120% 자동 판정 + 보정 계수 산출
        val deps = input.dependentsCount.coerceIn(1, 11)
        val children = input.children8to20Count.coerceAtLeast(0)
        var matchedPct = 100
        var calibrationFactor = 1.0

        if (input.incomeTax > 0L && refTaxableGross >= 1_060_000L) {
            val candidates = listOf(80, 100, 120)
            matchedPct = candidates.minByOrNull { pct ->
                abs(calculateNtsSimplifiedIncomeTax(refTaxableGross, deps, children, pct, 1.0) - input.incomeTax)
            } ?: 100

            val baseTaxAtMatched = calculateNtsSimplifiedIncomeTax(refTaxableGross, deps, children, matchedPct, 1.0)
            if (baseTaxAtMatched > 0L) {
                val diff = abs(input.incomeTax - baseTaxAtMatched)
                if (diff > 50L) {
                    val rawFactor = input.incomeTax.toDouble() / baseTaxAtMatched.toDouble()
                    if (rawFactor in 0.5..1.5) {
                        calibrationFactor = round(rawFactor * 10_000.0) / 10_000.0
                    } else {
                        warnings.add("직전 소득세가 국세청 간이세액표 기준과 크게 다릅니다. 부양가족 수나 비과세액을 확인해 주세요.")
                    }
                }
            }
            if (input.localIncomeTax > 0L) {
                val expectedLocal = floorToTen(input.incomeTax * 0.1)
                if (abs(input.localIncomeTax - expectedLocal) > 30L) {
                    warnings.add("지방소득세(${input.localIncomeTax}원)가 소득세의 10%(${expectedLocal}원)와 소폭 다릅니다.")
                }
            }
        }

        val hasManualInsurance = input.healthInsuranceBase > 0L || input.nationalPension > 0L
        val derivedSettings = currentSettings.copy(
            isConfigured = true,
            annualSalary = input.annualSalary.coerceAtLeast(0L),
            annualDivisor = safeDiv,
            baseSalary = finalBaseSalary,
            preservationAllowance = finalPreservation,
            hourlyWage = derivedHourlyWage,
            nonTaxableMonthly = input.nonTaxableMonthly.coerceAtLeast(0L),
            useSimplifiedTaxTable = true,
            dependentsCount = deps,
            children8to20Count = children,
            taxWithholdingPercent = matchedPct,
            taxCalibrationFactor = calibrationFactor,
            useAutoInsurance = !hasManualInsurance,
            healthInsuranceBase = input.healthInsuranceBase.coerceAtLeast(0L),
            healthInsuranceLongTerm = input.healthInsuranceLongTerm.coerceAtLeast(0L),
            nationalPension = input.nationalPension.coerceAtLeast(0L),
            unionFee = input.unionFee.coerceAtLeast(0L),
            employmentInsuranceRate = detectedEmploymentRate,
            incomeTaxRate = if (refTaxableGross > 0L && input.incomeTax > 0L) {
                round((input.incomeTax.toDouble() / refTaxableGross.toDouble()) * 1_000_000.0) / 1_000_000.0
            } else currentSettings.incomeTaxRate
        )

        // 직전 명세서 재현 검산
        val dummyPeriod = getBillingPeriod(LocalDate.of(2026, 12, 2), derivedSettings.periodStartDay, 0)
        val simExtraAmount = max(0L, refGross - derivedSettings.fixedBaseTotal)
        val simExtraList = if (simExtraAmount > 0L) {
            listOf(PeriodAdjustment(periodKey = dummyPeriod.key, label = "직전 연장·변동 수당", amount = simExtraAmount, isTaxable = true))
        } else emptyList()
        val lastMonthSim = calculatePeriodSummary(emptyList(), dummyPeriod, derivedSettings, adjustments = simExtraList)
        val zeroOtSim = calculatePeriodSummary(emptyList(), dummyPeriod, derivedSettings)
        val halfBonusSim = calculatePeriodSummary(
            emptyList(),
            dummyPeriod,
            derivedSettings,
            adjustments = listOf(
                PeriodAdjustment(
                    periodKey = dummyPeriod.key,
                    label = "명절 상여 (0.5개월)",
                    amount = derivedSettings.fixedBaseTotal / 2L,
                    isTaxable = true
                )
            )
        )

        val actualNetPay = if (input.grossPay > 0L && input.totalDeduction > 0L) {
            input.grossPay - input.totalDeduction
        } else if (refGross > 0L && sumDeductions > 0L) {
            refGross - sumDeductions
        } else {
            lastMonthSim.netPay
        }

        return PayslipCalibrationResult(
            derivedSettings = derivedSettings,
            contractMonthlyBase = contractMonthlyBase,
            payslipFixedBase = payslipFixedBase,
            contractVsPayslipDiff = contractVsPayslipDiff,
            grossCheckDiff = grossCheckDiff,
            deductionCheckDiff = deductionCheckDiff,
            weightedExtraHours = weightedExtraHours,
            derivedHourlyWage = derivedHourlyWage,
            usedOvertimeReverseCalc = usedOvertimeReverseCalc,
            matchedWithholdingPercent = matchedPct,
            taxCalibrationFactor = calibrationFactor,
            detectedEmploymentRate = detectedEmploymentRate,
            payslipActualNetPay = actualNetPay,
            simulatedLastMonthGross = lastMonthSim.grossPay,
            simulatedLastMonthDeduction = lastMonthSim.totalDeduction,
            simulatedLastMonthNetPay = lastMonthSim.netPay,
            simulatedNetPayDiff = lastMonthSim.netPay - actualNetPay,
            zeroOvertimeNetPay = zeroOtSim.netPay,
            halfMonthBonusNetPay = halfBonusSim.netPay,
            warnings = warnings
        )
    }

    fun snapClockInMillis(
        rawStartMillis: Long,
        isHoliday: Boolean,
        settings: SalarySettings
    ): Long {
        if (!settings.enableClockInSnap) return rawStartMillis

        val zdt = Instant.ofEpochMilli(rawStartMillis).atZone(zoneId)
        val date = zdt.toLocalDate()
        val time = zdt.toLocalTime()
        val totalMin = time.hour * 60 + time.minute
        val regularStartMin = settings.regularStartHour * 60 + settings.regularStartMinute
        val earlyDeadlineMin = settings.earlyDeadlineHour * 60 + settings.earlyDeadlineMinute

        val unit = settings.clockInUnitMinutes.coerceIn(5, 60)
        val snappedTime: LocalTime = if (!isHoliday && totalMin in (earlyDeadlineMin + 1)..regularStartMin) {
            LocalTime.of(settings.regularStartHour, settings.regularStartMinute)
        } else {
            val ceilMin = ((totalMin + unit - 1) / unit) * unit
            if (ceilMin >= 24 * 60) {
                return LocalDateTime.of(date.plusDays(1), LocalTime.MIDNIGHT)
                    .atZone(zoneId).toInstant().toEpochMilli()
            }
            LocalTime.of(ceilMin / 60, ceilMin % 60)
        }

        return LocalDateTime.of(date, snappedTime).atZone(zoneId).toInstant().toEpochMilli()
    }

    /**
     * 위치 기반 자동 출근 시 사용자 지정 분 단위(10/15/30/60분)로 올림 스냅
     * 예: unitMinutes=30일 때 07:01~07:30 -> 07:30, 07:31~08:30(평일 정규 구간) -> 08:30
     */
    fun snapClockInWithUnit(
        rawStartMillis: Long,
        isHoliday: Boolean,
        settings: SalarySettings,
        unitMinutes: Int = 30
    ): Long {
        if (!settings.enableClockInSnap) return rawStartMillis
        val unit = unitMinutes.coerceIn(5, 60)
        val zdt = Instant.ofEpochMilli(rawStartMillis).atZone(zoneId)
        val date = zdt.toLocalDate()
        val totalMin = zdt.hour * 60 + zdt.minute
        val regularStartMin = settings.regularStartHour * 60 + settings.regularStartMinute
        val earlyDeadlineMin = settings.earlyDeadlineHour * 60 + settings.earlyDeadlineMinute

        val snappedTime: LocalTime = if (!isHoliday && totalMin in (earlyDeadlineMin + 1)..regularStartMin) {
            LocalTime.of(settings.regularStartHour, settings.regularStartMinute)
        } else {
            val ceilMin = ((totalMin + unit - 1) / unit) * unit
            if (ceilMin >= 24 * 60) {
                return LocalDateTime.of(date.plusDays(1), LocalTime.MIDNIGHT)
                    .atZone(zoneId).toInstant().toEpochMilli()
            }
            LocalTime.of(ceilMin / 60, ceilMin % 60)
        }
        return LocalDateTime.of(date, snappedTime).atZone(zoneId).toInstant().toEpochMilli()
    }

    /**
     * 위치 이탈 시각 기준, 사용자 지정 단위(기본 15분)의 직전 퇴근 후보 2개 (이전 슬롯, 가까운 슬롯) 반환
     * 예: unit=15, 20:19 이탈 -> (20:00, 20:15)
     * 예: unit=30, 20:19 이탈 -> (19:30, 20:00)
     */
    fun computeExitQuarterOptions(exitMillis: Long, unitMinutes: Int = 15): Pair<Long, Long> {
        val unit = unitMinutes.coerceIn(5, 60)
        val zdt = Instant.ofEpochMilli(exitMillis).atZone(zoneId)
        val totalMin = zdt.hour * 60 + zdt.minute
        val flooredTotalMin = (totalMin / unit) * unit
        val nearSlot = zdt
            .withHour(flooredTotalMin / 60)
            .withMinute(flooredTotalMin % 60)
            .withSecond(0)
            .withNano(0)
        val prevSlot = nearSlot.minusMinutes(unit.toLong())
        return prevSlot.toInstant().toEpochMilli() to nearSlot.toInstant().toEpochMilli()
    }

    fun getBillingPeriod(
        referenceDate: LocalDate = LocalDate.now(),
        periodStartDay: Int = 16,
        offsetMonths: Int = 0
    ): BillingPeriod {
        val safeStartDay = periodStartDay.coerceIn(1, 28)
        val baseStart = if (referenceDate.dayOfMonth >= safeStartDay) {
            referenceDate.withDayOfMonth(safeStartDay)
        } else {
            referenceDate.minusMonths(1).withDayOfMonth(safeStartDay)
        }
        val shiftedStart = baseStart.plusMonths(offsetMonths.toLong())
        val shiftedEnd = shiftedStart.plusMonths(1).minusDays(1)
        return BillingPeriod(shiftedStart, shiftedEnd)
    }

    fun recordDate(record: WorkRecord): LocalDate {
        return Instant.ofEpochMilli(record.recognizedStartEpochMillis).atZone(zoneId).toLocalDate()
    }

    fun isInPeriod(record: WorkRecord, period: BillingPeriod): Boolean {
        val date = recordDate(record)
        return !date.isBefore(period.startDate) && !date.isAfter(period.endDate)
    }

    fun isNightHour(hour: Int, settings: SalarySettings): Boolean {
        val sH = settings.nightStartHour
        val eH = settings.nightEndHour
        return if (sH == eH) false else if (sH > eH) (hour >= sH || hour < eH) else (hour in sH until eH)
    }

    fun calculateShift(
        recognizedStartMillis: Long,
        endEpochMillis: Long,
        isHoliday: Boolean,
        breakMinutes: Int,
        settings: SalarySettings,
        scheduledBreakMinutes: Int = breakMinutes
    ): ShiftBreakdown {
        val rawMinutes = ((endEpochMillis - recognizedStartMillis) / 60_000L).toInt().coerceAtLeast(0)
        if (rawMinutes == 0) {
            return ShiftBreakdown(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0L, 0L, 0.0)
        }

        val effectiveBreak = when {
            rawMinutes <= breakMinutes -> 0
            rawMinutes < 240 -> 0
            rawMinutes < 480 -> min(breakMinutes, 30)
            else -> breakMinutes
        }

        val startZdt = Instant.ofEpochMilli(recognizedStartMillis).atZone(zoneId)
        val regularStartMillis = LocalDateTime.of(
            startZdt.toLocalDate(),
            LocalTime.of(settings.regularStartHour, settings.regularStartMinute)
        ).atZone(zoneId).toInstant().toEpochMilli()

        var nightMinutes = 0
        var earlyMinutes = 0

        for (offsetMin in 0 until rawMinutes) {
            val curMillis = recognizedStartMillis + offsetMin * 60_000L
            val zdt = Instant.ofEpochMilli(curMillis).atZone(zoneId)
            val h = zdt.hour
            if (isNightHour(h, settings)) {
                nightMinutes++
            }
            if (!isHoliday && curMillis < regularStartMillis) {
                earlyMinutes++
            }
        }

        val effTotalMin = max(0, rawMinutes - effectiveBreak)
        val effNightMin = max(0, nightMinutes - max(0, effectiveBreak - (rawMinutes - nightMinutes)))
        val totalHours = effTotalMin / 60.0
        val nightHolidayHours = effNightMin / 60.0
        val regularCap = settings.regularHours(scheduledBreakMinutes)

        val regularHours: Double
        val earlyOvertimeHours: Double
        val weekdayOvertimeHours: Double
        val holidayHours: Double
        val holidayOvertimeHours: Double
        val overtimePay: Long
        val holidayAndNightPay: Long

        if (isHoliday) {
            regularHours = 0.0
            earlyOvertimeHours = 0.0
            weekdayOvertimeHours = 0.0
            holidayHours = min(totalHours, regularCap)
            holidayOvertimeHours = max(0.0, totalHours - regularCap)

            overtimePay = 0L
            holidayAndNightPay = (
                holidayHours * settings.hourlyWage * settings.holidayMultiplier +
                holidayOvertimeHours * settings.hourlyWage * settings.holidayOvertimeMultiplier +
                nightHolidayHours * settings.hourlyWage * settings.nightAddMultiplier
            ).roundToLong()
        } else {
            regularHours = min(totalHours, regularCap)
            val totalOvertime = max(0.0, totalHours - regularCap)
            earlyOvertimeHours = min(earlyMinutes / 60.0, totalOvertime)
            weekdayOvertimeHours = max(0.0, totalOvertime - earlyOvertimeHours)
            holidayHours = 0.0
            holidayOvertimeHours = 0.0

            overtimePay = ((earlyOvertimeHours + weekdayOvertimeHours) * settings.hourlyWage * settings.overtimeMultiplier).roundToLong()
            holidayAndNightPay = (nightHolidayHours * settings.hourlyWage * settings.nightAddMultiplier).roundToLong()
        }

        val totalPayDouble = (overtimePay + holidayAndNightPay).toDouble()
        val equivHours = if (settings.hourlyWage > 0.0 && settings.overtimeMultiplier > 0.0) {
            totalPayDouble / (settings.hourlyWage * settings.overtimeMultiplier)
        } else 0.0

        return ShiftBreakdown(
            totalWorkedHours = totalHours,
            regularHours = regularHours,
            earlyOvertimeHours = earlyOvertimeHours,
            weekdayOvertimeHours = weekdayOvertimeHours,
            nightHolidayHours = nightHolidayHours,
            holidayHours = holidayHours,
            holidayOvertimeHours = holidayOvertimeHours,
            equivalentOvertimeHours = equivHours,
            overtimePay = overtimePay,
            holidayAndNightPay = holidayAndNightPay,
            scheduledRegularHours = regularCap
        )
    }

    fun calculateRecordShift(record: WorkRecord, settings: SalarySettings): ShiftBreakdown =
        calculateShift(
            record.recognizedStartEpochMillis,
            record.endEpochMillis,
            record.isHoliday,
            record.breakMinutes,
            settings,
            record.scheduledBreakMinutes ?: max(60, record.breakMinutes)
        )

    fun calculateLiveEarnings(
        recognizedStartMillis: Long,
        nowMillis: Long,
        isHoliday: Boolean,
        settings: SalarySettings
    ): LiveEarningsSnapshot {
        val nowZdt = Instant.ofEpochMilli(nowMillis).atZone(zoneId)
        val isNightNow = isNightHour(nowZdt.hour, settings)
        val nightAdd = settings.nightAddMultiplier

        if (nowMillis <= recognizedStartMillis) {
            val recTime = Instant.ofEpochMilli(recognizedStartMillis).atZone(zoneId).toLocalTime()
            val pendingLabel = String.format(
                Locale.US,
                "인정 출근(%02d:%02d) 대기 중",
                recTime.hour,
                recTime.minute
            )
            return LiveEarningsSnapshot(
                isPendingStart = true,
                totalLiveWon = 0L,
                baseAccrued = 0L,
                extraAccrued = 0L,
                perSecRate = 0.0,
                currentMultiplier = 0.0,
                isNightNow = isNightNow,
                modeLabel = pendingLabel,
                progressFraction = 0f,
                timerText = "00:00:00"
            )
        }

        val elapsedSec = max(0.0, (nowMillis - recognizedStartMillis) / 1000.0)
        val b = calculateShift(
            recognizedStartMillis = recognizedStartMillis,
            endEpochMillis = nowMillis,
            isHoliday = isHoliday,
            breakMinutes = settings.defaultBreakMinutes,
            settings = settings
        )

        val regularCap = settings.regularHours()
        val regularCapSec = regularCap * 3600.0
        val rawMin = max(0.0, (nowMillis - recognizedStartMillis) / 60_000.0)
        val effBreakMin = when {
            rawMin <= settings.defaultBreakMinutes -> 0
            rawMin < 240.0 -> 0
            rawMin < 480.0 -> min(settings.defaultBreakMinutes, 30)
            else -> settings.defaultBreakMinutes
        }
        val effWorkedSec = max(0.0, elapsedSec - effBreakMin * 60.0)
        val workedHoursNow = effWorkedSec / 3600.0

        val startZdt = Instant.ofEpochMilli(recognizedStartMillis).atZone(zoneId)
        val regularStartMillis = LocalDateTime.of(
            startZdt.toLocalDate(),
            LocalTime.of(settings.regularStartHour, settings.regularStartMinute)
        ).atZone(zoneId).toInstant().toEpochMilli()
        val isEarlyBeforeRegular = !isHoliday && nowMillis < regularStartMillis

        val currentMult: Double
        val modeLabel: String

        if (isHoliday) {
            if (workedHoursNow > regularCap) {
                currentMult = settings.holidayOvertimeMultiplier + (if (isNightNow) nightAdd else 0.0)
                modeLabel = if (isNightNow) {
                    String.format(Locale.US, "휴일연장+야간 (%.1f배)", currentMult)
                } else {
                    String.format(Locale.US, "휴일 연장 (%.1f배)", currentMult)
                }
            } else {
                currentMult = settings.holidayMultiplier + (if (isNightNow) nightAdd else 0.0)
                modeLabel = if (isNightNow) {
                    String.format(Locale.US, "휴일+야간 (%.1f배)", currentMult)
                } else {
                    String.format(Locale.US, "휴일 근무 (%.1f배)", currentMult)
                }
            }
        } else if (isEarlyBeforeRegular || workedHoursNow > regularCap) {
            currentMult = settings.overtimeMultiplier + (if (isNightNow) nightAdd else 0.0)
            val prefix = if (isEarlyBeforeRegular) "조출 연장" else "평일 연장"
            modeLabel = if (isNightNow) {
                String.format(Locale.US, "%s+야간 (%.1f배)", prefix, currentMult)
            } else {
                String.format(Locale.US, "%s (%.1f배)", prefix, currentMult)
            }
        } else {
            currentMult = 1.0 + (if (isNightNow) nightAdd else 0.0)
            modeLabel = if (isNightNow) {
                String.format(Locale.US, "정규+야간 (%.1f배)", currentMult)
            } else {
                "평일 정규 (1.0배)"
            }
        }

        val perSecRate = (settings.hourlyWage * currentMult) / 3600.0
        val regWorkedSec = if (isHoliday) 0.0 else min(effWorkedSec, regularCapSec)
        val baseAccrued = (regWorkedSec / 3600.0) * settings.hourlyWage

        val subMinSec = elapsedSec % 60.0
        val extraMultNow = when {
            isHoliday -> currentMult
            workedHoursNow > regularCap -> currentMult
            else -> if (isNightNow) nightAdd else 0.0
        }
        val extraAccrued = b.totalExtraPay.toDouble() + subMinSec * ((settings.hourlyWage * extraMultNow) / 3600.0)
        val totalLiveWon = floor(baseAccrued + extraAccrued).toLong()
        val progressFraction = if (regularCapSec > 0.0) {
            (effWorkedSec / regularCapSec).toFloat().coerceIn(0f, 1f)
        } else 1f

        val totalSecInt = elapsedSec.toLong()
        val hh = totalSecInt / 3600L
        val mm = (totalSecInt % 3600L) / 60L
        val ss = totalSecInt % 60L
        val timerText = String.format(Locale.US, "%02d:%02d:%02d", hh, mm, ss)

        return LiveEarningsSnapshot(
            isPendingStart = false,
            totalLiveWon = totalLiveWon,
            baseAccrued = floor(baseAccrued).toLong(),
            extraAccrued = floor(extraAccrued).toLong(),
            perSecRate = perSecRate,
            currentMultiplier = currentMult,
            isNightNow = isNightNow,
            modeLabel = modeLabel,
            progressFraction = progressFraction,
            timerText = timerText
        )
    }

    fun floorToTen(amount: Double): Long {
        if (amount <= 0.0) return 0L
        return (floor(amount / 10.0) * 10.0).toLong()
    }

    fun calculateDailySummary(
        date: LocalDate,
        records: List<WorkRecord>,
        settings: SalarySettings,
        activeStartMillis: Long? = null,
        activeIsHoliday: Boolean = false,
        nowMillis: Long = System.currentTimeMillis()
    ): DailyPaySummary {
        val dayRecords = records.filter { recordDate(it) == date }
        val breakdowns = dayRecords.map {
            calculateRecordShift(it, settings)
        }.toMutableList()

        if (activeStartMillis != null && nowMillis > activeStartMillis) {
            val activeDate = Instant.ofEpochMilli(activeStartMillis).atZone(zoneId).toLocalDate()
            if (activeDate == date) {
                breakdowns.add(
                    calculateShift(activeStartMillis, nowMillis, activeIsHoliday, settings.defaultBreakMinutes, settings)
                )
            }
        }

        val hasWork = breakdowns.isNotEmpty()
        val workedHours = breakdowns.sumOf { it.totalWorkedHours }
        val earlyHours = breakdowns.sumOf { it.earlyOvertimeHours }
        val otHours = breakdowns.sumOf { it.weekdayOvertimeHours }
        val holNightHours = breakdowns.sumOf { it.nightHolidayHours + it.holidayHours + it.holidayOvertimeHours }
        val extraPay = floorToTen(breakdowns.sumOf { it.totalExtraPay }.toDouble())
        val dayRegularHours = breakdowns.filter { it.regularHours > 0.0 }
            .maxOfOrNull { it.scheduledRegularHours } ?: 0.0
        val baseForDay = (settings.hourlyWage * dayRegularHours).roundToLong()

        return DailyPaySummary(
            date = date,
            hasWork = hasWork,
            totalWorkedHours = workedHours,
            earlyOvertimeHours = earlyHours,
            weekdayOvertimeHours = otHours,
            holidayAndNightHours = holNightHours,
            dailyBasePay = baseForDay,
            extraPay = extraPay,
            totalDailyPay = baseForDay + extraPay
        )
    }

    fun calculateWeeklySummary(
        referenceDate: LocalDate,
        records: List<WorkRecord>,
        settings: SalarySettings,
        activeStartMillis: Long? = null,
        activeIsHoliday: Boolean = false,
        nowMillis: Long = System.currentTimeMillis()
    ): WeeklyPaySummary {
        val weekStart = referenceDate.with(DayOfWeek.MONDAY)
        val weekEnd = weekStart.plusDays(6)

        var workDays = 0
        var totalHours = 0.0
        var totalExtraHours = 0.0
        var totalBase = 0L
        var totalExtra = 0L

        for (i in 0..6) {
            val d = weekStart.plusDays(i.toLong())
            val daily = calculateDailySummary(d, records, settings, activeStartMillis, activeIsHoliday, nowMillis)
            if (daily.hasWork) {
                workDays++
                totalHours += daily.totalWorkedHours
                totalExtraHours += daily.earlyOvertimeHours + daily.weekdayOvertimeHours + daily.holidayAndNightHours
                totalBase += daily.dailyBasePay
                totalExtra += daily.extraPay
            }
        }

        return WeeklyPaySummary(
            weekStart = weekStart,
            weekEnd = weekEnd,
            workDays = workDays,
            totalWorkedHours = totalHours,
            totalOvertimeAndHolidayHours = totalExtraHours,
            weeklyBasePay = totalBase,
            weeklyExtraPay = totalExtra,
            totalWeeklyPay = totalBase + totalExtra
        )
    }

    fun calculatePeriodSummary(
        records: List<WorkRecord>,
        period: BillingPeriod,
        settings: SalarySettings,
        activeStartMillis: Long? = null,
        activeIsHoliday: Boolean = false,
        nowMillis: Long = System.currentTimeMillis(),
        adjustments: List<PeriodAdjustment> = emptyList()
    ): PeriodSummary {
        val filtered = records.filter { isInPeriod(it, period) }
        val breakdowns = filtered.map {
            calculateRecordShift(it, settings)
        }.toMutableList()

        val activeDateInPeriod: LocalDate? = if (activeStartMillis != null && nowMillis > activeStartMillis) {
            val activeDate = Instant.ofEpochMilli(activeStartMillis).atZone(zoneId).toLocalDate()
            if (!activeDate.isBefore(period.startDate) && !activeDate.isAfter(period.endDate)) {
                breakdowns.add(
                    calculateShift(activeStartMillis, nowMillis, activeIsHoliday, settings.defaultBreakMinutes, settings)
                )
                activeDate
            } else null
        } else null

        val distinctWorkDays = (filtered.map { recordDate(it) } + listOfNotNull(activeDateInPeriod)).distinct().size

        val totalWorkedHours = breakdowns.sumOf { it.totalWorkedHours }
        val earlyOvertimeHours = breakdowns.sumOf { it.earlyOvertimeHours }
        val weekdayOvertimeHours = breakdowns.sumOf { it.weekdayOvertimeHours }
        val nightHolidayHours = breakdowns.sumOf { it.nightHolidayHours }
        val holidayHours = breakdowns.sumOf { it.holidayHours }
        val holidayOvertimeHours = breakdowns.sumOf { it.holidayOvertimeHours }
        val equivalentOvertimeHours = breakdowns.sumOf { it.equivalentOvertimeHours }

        val rawOvertimePay = (earlyOvertimeHours + weekdayOvertimeHours) * settings.hourlyWage * settings.overtimeMultiplier
        val rawHolidayAndNightPay =
            holidayHours * settings.hourlyWage * settings.holidayMultiplier +
            holidayOvertimeHours * settings.hourlyWage * settings.holidayOvertimeMultiplier +
            nightHolidayHours * settings.hourlyWage * settings.nightAddMultiplier
        val overtimePay = floorToTen(rawOvertimePay)
        val holidayAndNightPay = floorToTen(rawHolidayAndNightPay)
        val totalExtraPay = floorToTen(rawOvertimePay + rawHolidayAndNightPay)

        val periodAdjustments = adjustments.filter { it.periodKey == period.key }
        val taxableBonuses = periodAdjustments.filter { it.amount > 0L && it.isTaxable }.sumOf { it.amount }
        val nonTaxableBonuses = periodAdjustments.filter { it.amount > 0L && !it.isTaxable }.sumOf { it.amount }
        val bonusAndExtraAllowance = taxableBonuses + nonTaxableBonuses
        val extraDeduction = periodAdjustments.filter { it.amount < 0L }.sumOf { -it.amount }

        val grossPay = settings.fixedBaseTotal + totalExtraPay + bonusAndExtraAllowance
        val taxableGross = max(0L, grossPay - settings.nonTaxableMonthly - nonTaxableBonuses)

        val healthBase: Long
        val healthLtc: Long
        val pension: Long
        if (settings.useAutoInsurance) {
            val insBase = max(0L, settings.fixedBaseTotal - settings.nonTaxableMonthly)
            if (insBase > 0L) {
                val pensionBase = insBase.coerceIn(390_000L, 6_170_000L)
                pension = floorToTen(pensionBase * 0.045)
                healthBase = floorToTen(insBase * 0.03545)
                healthLtc = floorToTen(healthBase * 0.1295)
            } else {
                pension = 0L
                healthBase = 0L
                healthLtc = 0L
            }
        } else {
            healthBase = settings.healthInsuranceBase
            healthLtc = settings.healthInsuranceLongTerm
            pension = settings.nationalPension
        }

        val employmentInsurance = floorToTen(taxableGross * settings.employmentInsuranceRate)
        val incomeTax = if (settings.useSimplifiedTaxTable) {
            calculateNtsSimplifiedIncomeTax(
                monthlyTaxableWon = taxableGross,
                dependentsCount = settings.dependentsCount,
                children8to20Count = settings.children8to20Count,
                withholdingPercent = settings.taxWithholdingPercent,
                calibrationFactor = settings.taxCalibrationFactor
            )
        } else {
            floorToTen(taxableGross * settings.incomeTaxRate)
        }
        val localIncomeTax = floorToTen(incomeTax * 0.1)

        val totalDeduction = incomeTax +
            localIncomeTax +
            healthBase +
            healthLtc +
            pension +
            employmentInsurance +
            settings.unionFee +
            extraDeduction

        val netPay = grossPay - totalDeduction

        return PeriodSummary(
            period = period,
            workDays = distinctWorkDays,
            totalWorkedHours = totalWorkedHours,
            earlyOvertimeHours = earlyOvertimeHours,
            weekdayOvertimeHours = weekdayOvertimeHours,
            nightHolidayHours = nightHolidayHours,
            holidayHours = holidayHours,
            holidayOvertimeHours = holidayOvertimeHours,
            equivalentOvertimeHours = equivalentOvertimeHours,
            baseSalary = settings.baseSalary,
            preservationAllowance = settings.preservationAllowance,
            overtimePay = overtimePay,
            holidayAndNightPay = holidayAndNightPay,
            totalExtraPay = totalExtraPay,
            bonusAndExtraAllowance = bonusAndExtraAllowance,
            extraDeduction = extraDeduction,
            grossPay = grossPay,
            incomeTax = incomeTax,
            localIncomeTax = localIncomeTax,
            healthInsuranceBase = healthBase,
            healthInsuranceLongTerm = healthLtc,
            nationalPension = pension,
            employmentInsurance = employmentInsurance,
            unionFee = settings.unionFee,
            totalDeduction = totalDeduction,
            netPay = netPay
        )
    }
}
