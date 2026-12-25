import { lookupNtsBaseTax } from './ntsTaxTable';
import {
  type BillingPeriod,
  type DailyPaySummary,
  type LiveEarningsSnapshot,
  type PayslipCalibrationInput,
  type PayslipCalibrationResult,
  type PeriodAdjustment,
  type PeriodSummary,
  type SalarySettings,
  type ShiftBreakdown,
  type WeeklyPaySummary,
  type WorkRecord,
  createDefaultSalarySettings,
  getFixedBaseTotal,
  getPayslipExtraPay,
  getRegularHoursPerDay,
  getRecordedBreakSchedule,
} from './models';

function clamp(val: number, minVal: number, maxVal: number): number {
  return Math.min(maxVal, Math.max(minVal, val));
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

export function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function todayLocalDateStr(nowMillis: number = Date.now()): string {
  return formatLocalDate(new Date(nowMillis));
}

export function localDateFromMillis(epochMillis: number): string {
  return formatLocalDate(new Date(epochMillis));
}

export function localDateTimeToMillis(
  dateStr: string,
  hour: number,
  minute: number,
  second = 0,
): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hour, minute, second, 0).getTime();
}

export function addDays(dateStr: string, days: number): string {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + days);
  return formatLocalDate(dt);
}

export function addMonths(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetMonthIndex = (m - 1) + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const safeDay = Math.min(d, maxDay);
  return formatLocalDate(new Date(targetYear, normalizedMonth, safeDay));
}

export function isWeekend(dateStr: string): boolean {
  const dow = parseLocalDate(dateStr).getDay();
  return dow === 0 || dow === 6;
}

export function floorToTen(amount: number): number {
  if (amount <= 0) return 0;
  return Math.floor((amount + 1e-6) / 10) * 10;
}

/**
 * 기본연봉과 분할 기준(12/13/14/16개월 등)으로부터 월 고정급과 표준 통상시급(209시간 기준)을 산출
 */
export function deriveFromAnnualSalary(
  annualSalary: number,
  divisor: number,
  nonTaxableMonthly = 0,
): { monthlyBase: number; hourlyWage: number } {
  const safeDiv = clamp(Math.trunc(divisor), 1, 24);
  const monthlyBase = annualSalary > 0 ? Math.round(annualSalary / safeDiv) : 0;
  const hourlyBase = Math.max(0, monthlyBase - nonTaxableMonthly);
  const hourlyWage = hourlyBase > 0 ? Math.round((hourlyBase / 209.0) * 100.0) / 100.0 : 0;
  return { monthlyBase, hourlyWage };
}

/**
 * 명세서의 연장수당 금액과 연장시간으로 통상시급(1.0배)을 역산
 */
export function reverseCalculateHourlyWage(
  overtimePayWon: number,
  overtimeHours: number,
  multiplier = 1.5,
): number {
  if (overtimePayWon <= 0 || overtimeHours <= 0 || multiplier <= 0) return 0;
  const raw = overtimePayWon / overtimeHours / multiplier;
  return Math.round(raw * 100.0) / 100.0;
}

/**
 * 2026년 국세청 근로소득 간이세액표 (소득세법 시행령 별표 2) 기반 월 근로소득세 계산
 * - Android SalaryCalculator.kt와 1원 단위 일치
 */
export function calculateNtsSimplifiedIncomeTax(
  monthlyTaxableWon: number,
  dependentsCount = 1,
  children8to20Count = 0,
  withholdingPercent = 100,
  calibrationFactor = 1.0,
): number {
  if (monthlyTaxableWon < 1_060_000) return 0;

  const deps = clamp(Math.trunc(dependentsCount), 1, 11);
  const children = Math.max(0, Math.trunc(children8to20Count));
  const pct = clamp(Math.trunc(withholdingPercent), 80, 120);
  const cal = clamp(calibrationFactor, 0.5, 1.5);

  let monthlyTax: number;
  if (monthlyTaxableWon > 10_000_000) {
    const baseAt10M = lookupNtsBaseTax(10_000_000, deps);
    let overTax: number;
    if (monthlyTaxableWon <= 14_000_000) {
      overTax = (monthlyTaxableWon - 10_000_000) * 0.98 * 0.35 + 25_000;
    } else if (monthlyTaxableWon <= 28_000_000) {
      overTax = 1_397_000 + (monthlyTaxableWon - 14_000_000) * 0.98 * 0.38;
    } else if (monthlyTaxableWon <= 30_000_000) {
      overTax = 6_610_600 + (monthlyTaxableWon - 28_000_000) * 0.98 * 0.4;
    } else if (monthlyTaxableWon <= 45_000_000) {
      overTax = 7_394_600 + (monthlyTaxableWon - 30_000_000) * 0.4;
    } else if (monthlyTaxableWon <= 87_000_000) {
      overTax = 13_394_600 + (monthlyTaxableWon - 45_000_000) * 0.42;
    } else {
      overTax = 31_034_600 + (monthlyTaxableWon - 87_000_000) * 0.45;
    }
    monthlyTax = baseAt10M + overTax;
  } else {
    monthlyTax = lookupNtsBaseTax(monthlyTaxableWon, deps);
  }

  let childDed: number;
  if (children <= 0) childDed = 0;
  else if (children === 1) childDed = 20_830;
  else if (children === 2) childDed = 45_830;
  else childDed = 45_830 + (children - 2) * 33_330;

  monthlyTax = Math.max(0, monthlyTax - childDed);
  monthlyTax *= (pct / 100.0) * cal;
  return floorToTen(monthlyTax);
}

/**
 * 근로계약서(연봉/분할) + 직전 월급명세서(5개 블록)를 교차 역산·검산하여 맞춤 급여 프로필 산출
 */
export function calibrateFromContractAndPayslip(
  input: PayslipCalibrationInput,
  currentSettings: SalarySettings = createDefaultSalarySettings(),
): PayslipCalibrationResult {
  const warnings: string[] = [];
  const extraPay = getPayslipExtraPay(input);
  const safeDiv = clamp(Math.trunc(input.annualDivisor), 1, 24);
  const contractMonthlyBase =
    input.annualSalary > 0 ? Math.round(input.annualSalary / safeDiv) : 0;

  let finalBaseSalary: number;
  let finalPreservation: number;
  if (input.baseSalary > 0 || input.preservationAllowance > 0) {
    finalBaseSalary = Math.max(0, Math.round(input.baseSalary));
    finalPreservation = Math.max(0, Math.round(input.preservationAllowance));
  } else if (contractMonthlyBase > 0) {
    finalBaseSalary = contractMonthlyBase;
    finalPreservation = 0;
  } else if (input.grossPay > 0) {
    finalBaseSalary = Math.max(0, Math.round(input.grossPay - extraPay));
    finalPreservation = 0;
  } else {
    finalBaseSalary = 0;
    finalPreservation = 0;
  }
  const payslipFixedBase = finalBaseSalary + finalPreservation;

  const contractVsPayslipDiff =
    contractMonthlyBase > 0 && payslipFixedBase > 0
      ? payslipFixedBase - contractMonthlyBase
      : 0;
  if (Math.abs(contractVsPayslipDiff) >= 1_000) {
    warnings.push(
      `계약서 월 환산액과 명세서 고정급(기준급+보전수당) 사이에 ${Math.abs(contractVsPayslipDiff).toLocaleString('ko-KR')}원 차이가 있습니다. 분할 기준(÷12/÷13 등) 또는 추가 고정수당을 확인해 주세요.`,
    );
  }

  const grossCheckDiff =
    input.grossPay > 0 && (payslipFixedBase > 0 || extraPay > 0)
      ? input.grossPay - (payslipFixedBase + extraPay)
      : 0;
  if (Math.abs(grossCheckDiff) >= 100) {
    warnings.push(
      `지급총액과 (기준급+보전수당+연장·휴일·야간수당) 합계가 ${Math.abs(grossCheckDiff).toLocaleString('ko-KR')}원 다릅니다. 직전 달에 일회성 수당·상여가 포함됐거나 입력 오타가 있는지 확인해 주세요.`,
    );
  }

  const sumDeductions =
    input.incomeTax +
    input.localIncomeTax +
    input.healthInsuranceBase +
    input.healthInsuranceLongTerm +
    input.nationalPension +
    input.employmentInsurance +
    input.unionFee;
  const deductionCheckDiff =
    input.totalDeduction > 0 && sumDeductions > 0
      ? input.totalDeduction - sumDeductions
      : 0;
  if (Math.abs(deductionCheckDiff) >= 100) {
    warnings.push(
      `공제총액과 세부 공제 합계가 ${Math.abs(deductionCheckDiff).toLocaleString('ko-KR')}원 다릅니다. 기타 회비나 공제 항목을 확인해 주세요.`,
    );
  }

  // 4개 근무시간(연장/야간/휴일/휴일연장) 가중 합산으로 통상시급 1.0배 정확 역산
  const weightedExtraHours =
    Math.max(0, input.overtimeHours) * currentSettings.overtimeMultiplier +
    Math.max(0, input.nightHours) * currentSettings.nightAddMultiplier +
    Math.max(0, input.holidayHours) * currentSettings.holidayMultiplier +
    Math.max(0, input.holidayOvertimeHours) * currentSettings.holidayOvertimeMultiplier;

  let usedOvertimeReverseCalc: boolean;
  let derivedHourlyWage: number;
  if (extraPay > 0 && weightedExtraHours > 0) {
    derivedHourlyWage = Math.round((extraPay / weightedExtraHours) * 100.0) / 100.0;
    usedOvertimeReverseCalc = true;
  } else {
    const baseForHourly = Math.max(0, payslipFixedBase - input.nonTaxableMonthly);
    derivedHourlyWage =
      baseForHourly > 0 ? Math.round((baseForHourly / 209.0) * 100.0) / 100.0 : 0;
    usedOvertimeReverseCalc = false;
  }

  const refGross =
    input.grossPay > 0 ? input.grossPay : payslipFixedBase + extraPay;
  const refTaxableGross = Math.max(0, refGross - input.nonTaxableMonthly);

  // 고용보험 요율 검증 (기본 0.9%, ±20원 이내면 표준 0.9% 유지)
  let detectedEmploymentRate = 0.009;
  if (input.employmentInsurance > 0 && refTaxableGross > 0) {
    const stdEmp = floorToTen(refTaxableGross * 0.009);
    if (Math.abs(input.employmentInsurance - stdEmp) <= 20) {
      detectedEmploymentRate = 0.009;
    } else {
      const rawRate = clamp(input.employmentInsurance / refTaxableGross, 0, 0.05);
      const rounded = Math.round(rawRate * 100_000.0) / 100_000.0;
      warnings.push(
        `고용보험료가 표준 0.9%(${stdEmp.toLocaleString('ko-KR')}원)와 다릅니다. 월 비과세액이 있거나 요율이 다를 수 있어 감지된 비율(${(rounded * 100).toFixed(3)}%)로 반영했습니다.`,
      );
      detectedEmploymentRate = rounded;
    }
  }

  // 2026 국세청 간이세액표 80% / 100% / 120% 자동 판정 + 보정 계수 산출
  const deps = clamp(Math.trunc(input.dependentsCount), 1, 11);
  const children = Math.max(0, Math.trunc(input.children8to20Count));
  let matchedPct = 100;
  let calibrationFactor = 1.0;

  if (input.incomeTax > 0 && refTaxableGross >= 1_060_000) {
    const candidates = [80, 100, 120];
    let bestPct = 100;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const pct of candidates) {
      const diff = Math.abs(
        calculateNtsSimplifiedIncomeTax(refTaxableGross, deps, children, pct, 1.0) -
          input.incomeTax,
      );
      if (diff < bestDiff) {
        bestDiff = diff;
        bestPct = pct;
      }
    }
    matchedPct = bestPct;

    const baseTaxAtMatched = calculateNtsSimplifiedIncomeTax(
      refTaxableGross,
      deps,
      children,
      matchedPct,
      1.0,
    );
    if (baseTaxAtMatched > 0) {
      const diff = Math.abs(input.incomeTax - baseTaxAtMatched);
      if (diff > 50) {
        const rawFactor = input.incomeTax / baseTaxAtMatched;
        if (rawFactor >= 0.5 && rawFactor <= 1.5) {
          calibrationFactor = Math.round(rawFactor * 10_000.0) / 10_000.0;
        } else {
          warnings.push(
            '직전 소득세가 국세청 간이세액표 기준과 크게 다릅니다. 부양가족 수나 비과세액을 확인해 주세요.',
          );
        }
      }
    }
    if (input.localIncomeTax > 0) {
      const expectedLocal = floorToTen(input.incomeTax * 0.1);
      if (Math.abs(input.localIncomeTax - expectedLocal) > 30) {
        warnings.push(
          `지방소득세(${input.localIncomeTax.toLocaleString('ko-KR')}원)가 소득세의 10%(${expectedLocal.toLocaleString('ko-KR')}원)와 소폭 다릅니다.`,
        );
      }
    }
  }

  const hasManualInsurance = input.healthInsuranceBase > 0 || input.nationalPension > 0;
  const derivedSettings: SalarySettings = {
    ...currentSettings,
    isConfigured: true,
    annualSalary: Math.max(0, Math.round(input.annualSalary)),
    annualDivisor: safeDiv,
    baseSalary: finalBaseSalary,
    preservationAllowance: finalPreservation,
    hourlyWage: derivedHourlyWage,
    nonTaxableMonthly: Math.max(0, Math.round(input.nonTaxableMonthly)),
    useSimplifiedTaxTable: true,
    dependentsCount: deps,
    children8to20Count: children,
    taxWithholdingPercent: matchedPct,
    taxCalibrationFactor: calibrationFactor,
    useAutoInsurance: !hasManualInsurance,
    healthInsuranceBase: Math.max(0, Math.round(input.healthInsuranceBase)),
    healthInsuranceLongTerm: Math.max(0, Math.round(input.healthInsuranceLongTerm)),
    nationalPension: Math.max(0, Math.round(input.nationalPension)),
    unionFee: Math.max(0, Math.round(input.unionFee)),
    employmentInsuranceRate: detectedEmploymentRate,
    incomeTaxRate:
      refTaxableGross > 0 && input.incomeTax > 0
        ? Math.round((input.incomeTax / refTaxableGross) * 1_000_000.0) / 1_000_000.0
        : currentSettings.incomeTaxRate,
  };

  // 직전 명세서 재현 검산
  const dummyPeriod = getBillingPeriod('2026-12-02', derivedSettings.periodStartDay, 0);
  const fixedTotal = getFixedBaseTotal(derivedSettings);
  const simExtraAmount = Math.max(0, refGross - fixedTotal);
  const simExtraList: PeriodAdjustment[] =
    simExtraAmount > 0
      ? [
          {
            id: 'sim-extra',
            periodKey: dummyPeriod.key,
            label: '직전 연장·변동 수당',
            amount: simExtraAmount,
            isTaxable: true,
          },
        ]
      : [];

  const lastMonthSim = calculatePeriodSummary([], dummyPeriod, derivedSettings, {
    adjustments: simExtraList,
  });
  const zeroOtSim = calculatePeriodSummary([], dummyPeriod, derivedSettings);
  const halfBonusSim = calculatePeriodSummary([], dummyPeriod, derivedSettings, {
    adjustments: [
      {
        id: 'sim-half-bonus',
        periodKey: dummyPeriod.key,
        label: '명절 상여 (0.5개월)',
        amount: Math.floor(fixedTotal / 2),
        isTaxable: true,
      },
    ],
  });

  let actualNetPay: number;
  if (input.grossPay > 0 && input.totalDeduction > 0) {
    actualNetPay = input.grossPay - input.totalDeduction;
  } else if (refGross > 0 && sumDeductions > 0) {
    actualNetPay = refGross - sumDeductions;
  } else {
    actualNetPay = lastMonthSim.netPay;
  }

  return {
    derivedSettings,
    contractMonthlyBase,
    payslipFixedBase,
    contractVsPayslipDiff,
    grossCheckDiff,
    deductionCheckDiff,
    weightedExtraHours,
    derivedHourlyWage,
    usedOvertimeReverseCalc,
    matchedWithholdingPercent: matchedPct,
    taxCalibrationFactor: calibrationFactor,
    detectedEmploymentRate,
    payslipActualNetPay: actualNetPay,
    simulatedLastMonthGross: lastMonthSim.grossPay,
    simulatedLastMonthDeduction: lastMonthSim.totalDeduction,
    simulatedLastMonthNetPay: lastMonthSim.netPay,
    simulatedNetPayDiff: lastMonthSim.netPay - actualNetPay,
    zeroOvertimeGrossPay: zeroOtSim.grossPay,
    halfMonthBonusGrossPay: halfBonusSim.grossPay,
    zeroOvertimeNetPay: zeroOtSim.netPay,
    halfMonthBonusNetPay: halfBonusSim.netPay,
    warnings,
  };
}

export function snapClockInMillis(
  rawStartMillis: number,
  isHoliday: boolean,
  settings: SalarySettings,
  overrideUnitMinutes?: number,
): number {
  if (!settings.enableClockInSnap) return rawStartMillis;

  const unit = clamp(
    Math.trunc(overrideUnitMinutes ?? settings.clockInUnitMinutes ?? 30),
    5,
    60,
  );
  const dt = new Date(rawStartMillis);
  const dateStr = formatLocalDate(dt);
  const totalMin = dt.getHours() * 60 + dt.getMinutes();
  const regularStartMin = settings.regularStartHour * 60 + settings.regularStartMinute;
  const rawEarlyDeadlineMin = settings.earlyDeadlineHour * 60 + settings.earlyDeadlineMinute;
  const earlyDeadlineMin = Math.min(rawEarlyDeadlineMin, Math.max(0, regularStartMin - 1));

  if (!isHoliday && totalMin >= earlyDeadlineMin + 1 && totalMin <= regularStartMin) {
    return localDateTimeToMillis(dateStr, settings.regularStartHour, settings.regularStartMinute);
  }

  const ceilMin = Math.floor((totalMin + unit - 1) / unit) * unit;
  if (ceilMin >= 24 * 60) {
    return localDateTimeToMillis(addDays(dateStr, 1), 0, 0);
  }
  return localDateTimeToMillis(dateStr, Math.floor(ceilMin / 60), ceilMin % 60);
}

/** Round recognized clock-out down on the local clock, including seconds. */
export function snapClockOutMillis(endMillis: number, unitMinutes = 15): number {
  const unit = clamp(Math.trunc(unitMinutes) || 15, 5, 60);
  const dt = new Date(endMillis);
  const minutes = dt.getHours() * 60 + dt.getMinutes();
  // Subtract the local-clock remainder to preserve the actual occurrence of a repeated DST hour.
  return endMillis - (minutes % unit) * 60_000 - dt.getSeconds() * 1000 - dt.getMilliseconds();
}

/**
 * 퇴근 시각 기준, 사용자 설정 단위(기본 15분)와 질문 범위(기본 30분)만큼
 * 기본 후보(primarySlots)와 확장 시 보여줄 이전 후보(expandedSlots)를 오름차순 반환
 * 예: 20:19, unit=15, range=30 -> primarySlots=[20:00, 20:15], expandedSlots=[19:00, 19:15, 19:30, 19:45]
 */
export function computeClockOutOptions(
  referenceMillis: number,
  unitMinutes = 15,
  rangeMinutes = 30,
  extraSlotCount = 4,
): { primarySlots: number[]; expandedSlots: number[]; nearSlotMillis: number } {
  const unit = clamp(Math.trunc(unitMinutes) || 15, 5, 60);
  const range = clamp(Math.trunc(rangeMinutes) || 30, unit, 180);
  const primaryCount = clamp(Math.floor(range / unit), 2, 8);
  const extraCount = clamp(Math.trunc(extraSlotCount), 0, 12);

  const nearSlotMillis = snapClockOutMillis(referenceMillis, unit);
  const stepMs = unit * 60_000;

  const primarySlots: number[] = [];
  for (let i = primaryCount - 1; i >= 0; i--) {
    primarySlots.push(nearSlotMillis - i * stepMs);
  }

  const expandedSlots: number[] = [];
  for (let i = primaryCount + extraCount - 1; i >= primaryCount; i--) {
    expandedSlots.push(nearSlotMillis - i * stepMs);
  }

  return { primarySlots, expandedSlots, nearSlotMillis };
}

export function getBillingPeriod(
  referenceDateStr: string = todayLocalDateStr(),
  periodStartDay = 16,
  offsetMonths = 0,
): BillingPeriod {
  const safeStartDay = clamp(Math.trunc(periodStartDay), 1, 28);
  const [y, m, d] = referenceDateStr.split('-').map(Number);

  let baseStart: string;
  if (d >= safeStartDay) {
    baseStart = `${y}-${pad2(m)}-${pad2(safeStartDay)}`;
  } else {
    const prevMonth = addMonths(`${y}-${pad2(m)}-01`, -1);
    const [py, pm] = prevMonth.split('-').map(Number);
    baseStart = `${py}-${pad2(pm)}-${pad2(safeStartDay)}`;
  }

  const shiftedStart = addMonths(baseStart, offsetMonths);
  const shiftedEnd = addDays(addMonths(shiftedStart, 1), -1);
  return {
    startDate: shiftedStart,
    endDate: shiftedEnd,
    key: shiftedStart,
  };
}

export function recordDate(record: WorkRecord): string {
  return localDateFromMillis(record.recognizedStartEpochMillis);
}

export function isInPeriod(record: WorkRecord, period: BillingPeriod): boolean {
  const d = recordDate(record);
  return d >= period.startDate && d <= period.endDate;
}

export function isNightHour(hour: number, settings: SalarySettings): boolean {
  const sH = settings.nightStartHour;
  const eH = settings.nightEndHour;
  if (sH === eH) return false;
  if (sH > eH) return hour >= sH || hour < eH;
  return hour >= sH && hour < eH;
}

export function calculateShift(
  recognizedStartMillis: number,
  endEpochMillis: number,
  isHoliday: boolean,
  breakMinutes: number,
  settings: SalarySettings,
  scheduledBreakMinutes = breakMinutes,
  precise = false,
): ShiftBreakdown {
  const elapsedMinutes = Math.max(0, (endEpochMillis - recognizedStartMillis) / 60_000);
  const rawMinutes = precise ? elapsedMinutes : Math.trunc(elapsedMinutes);
  if (rawMinutes === 0) {
    return {
      scheduledRegularHours: 0,
      totalWorkedHours: 0,
      regularHours: 0,
      earlyOvertimeHours: 0,
      weekdayOvertimeHours: 0,
      nightHolidayHours: 0,
      holidayHours: 0,
      holidayOvertimeHours: 0,
      equivalentOvertimeHours: 0,
      overtimePay: 0,
      holidayAndNightPay: 0,
      totalExtraPay: 0,
    };
  }

  const startDateStr = localDateFromMillis(recognizedStartMillis);
  let effectiveBreak: number;
  if (settings.useBreakWindow) {
    if (breakMinutes !== scheduledBreakMinutes) {
      effectiveBreak = Math.min(rawMinutes, Math.max(0, breakMinutes));
    } else {
      const lsh = settings.lunchStartHour ?? 12;
      const lsm = settings.lunchStartMinute ?? 0;
      const leh = settings.lunchEndHour ?? 13;
      const lem = settings.lunchEndMinute ?? 0;
      let lunchOverlapMin = 0;
      if (!(lsh === leh && lsm === lem)) {
        for (const dayOffset of [-1, 0, 1]) {
          const dStr = dayOffset === 0 ? startDateStr : addDays(startDateStr, dayOffset);
          const wStart = localDateTimeToMillis(dStr, lsh, lsm);
          let wEnd = localDateTimeToMillis(dStr, leh, lem);
          if (wEnd <= wStart) wEnd += 86_400_000;
          const oStart = Math.max(recognizedStartMillis, wStart);
          const oEnd = Math.min(endEpochMillis, wEnd);
          if (oEnd > oStart) lunchOverlapMin += (oEnd - oStart) / 60_000.0;
        }
      }
      const extraBreak = Math.max(0, settings.morningBreakMinutes + settings.afternoonBreakMinutes);
      const firstTierExtra = Math.min(extraBreak, 15);
      const extraApplied = rawMinutes < 240
        ? 0
        : rawMinutes < 480
          ? Math.min(rawMinutes - 240, firstTierExtra)
          : Math.min(rawMinutes - 480 + firstTierExtra, extraBreak);
      effectiveBreak = Math.min(rawMinutes, lunchOverlapMin + extraApplied);
    }
  } else if (breakMinutes <= 0) {
    effectiveBreak = 0;
  } else if (rawMinutes >= 240 && breakMinutes >= rawMinutes) {
    effectiveBreak = rawMinutes;
  } else if (rawMinutes < 240) {
    effectiveBreak = 0;
  } else if (rawMinutes < 480) {
    effectiveBreak = Math.min(rawMinutes - 240, Math.min(breakMinutes, 30));
  } else {
    const firstTierBreak = Math.min(breakMinutes, 30);
    effectiveBreak = Math.min(rawMinutes - 480 + firstTierBreak, breakMinutes);
  }

  const regularStartMillis = localDateTimeToMillis(
    startDateStr,
    settings.regularStartHour,
    settings.regularStartMinute,
  );

  let nightMinutes = 0;
  let earlyMinutes = 0;

  const maxLoopMin = Math.min(rawMinutes, 48 * 60);
  for (let offsetMin = 0; offsetMin < maxLoopMin; offsetMin++) {
    const curMillis = recognizedStartMillis + offsetMin * 60_000;
    const fraction = Math.min(1, rawMinutes - offsetMin);
    const h = new Date(curMillis).getHours();
    if (isNightHour(h, settings)) {
      nightMinutes += fraction;
    }
    if (!isHoliday && curMillis < regularStartMillis) {
      earlyMinutes += fraction;
    }
  }

  const effTotalMin = Math.max(0, rawMinutes - effectiveBreak);
  const effNightMin = Math.max(
    0,
    nightMinutes - Math.max(0, effectiveBreak - (rawMinutes - nightMinutes)),
  );
  const totalHours = effTotalMin / 60.0;
  const nightHolidayHours = effNightMin / 60.0;
  const regularCap = getRegularHoursPerDay(settings, scheduledBreakMinutes);

  let regularHours: number;
  let earlyOvertimeHours: number;
  let weekdayOvertimeHours: number;
  let holidayHours: number;
  let holidayOvertimeHours: number;
  let overtimePay: number;
  let holidayAndNightPay: number;

  const roundPay = precise ? Math.floor : Math.round;
  if (isHoliday) {
    regularHours = 0;
    earlyOvertimeHours = 0;
    weekdayOvertimeHours = 0;
    holidayHours = Math.min(totalHours, regularCap);
    holidayOvertimeHours = Math.max(0, totalHours - regularCap);

    overtimePay = 0;
    holidayAndNightPay = roundPay(
      holidayHours * settings.hourlyWage * settings.holidayMultiplier +
        holidayOvertimeHours * settings.hourlyWage * settings.holidayOvertimeMultiplier +
        nightHolidayHours * settings.hourlyWage * settings.nightAddMultiplier,
    );
  } else {
    regularHours = Math.min(totalHours, regularCap);
    const totalOvertime = Math.max(0, totalHours - regularCap);
    earlyOvertimeHours = Math.min(earlyMinutes / 60.0, totalOvertime);
    weekdayOvertimeHours = Math.max(0, totalOvertime - earlyOvertimeHours);
    holidayHours = 0;
    holidayOvertimeHours = 0;

    overtimePay = roundPay(
      (earlyOvertimeHours + weekdayOvertimeHours) *
        settings.hourlyWage *
        settings.overtimeMultiplier,
    );
    holidayAndNightPay = roundPay(
      nightHolidayHours * settings.hourlyWage * settings.nightAddMultiplier,
    );
  }

  const totalExtraPay = overtimePay + holidayAndNightPay;
  const equivalentOvertimeHours =
    settings.hourlyWage > 0 && settings.overtimeMultiplier > 0
      ? totalExtraPay / (settings.hourlyWage * settings.overtimeMultiplier)
      : 0;

  return {
    scheduledRegularHours: regularCap,
    totalWorkedHours: totalHours,
    regularHours,
    earlyOvertimeHours,
    weekdayOvertimeHours,
    nightHolidayHours,
    holidayHours,
    holidayOvertimeHours,
    equivalentOvertimeHours,
    overtimePay,
    holidayAndNightPay,
    totalExtraPay,
  };
}

export function calculateRecordShift(record: WorkRecord, settings: SalarySettings, precise = false): ShiftBreakdown {
  if (record.leaveType === 'annual') {
    const fullReg = getRegularHoursPerDay(settings);
    return {
      scheduledRegularHours: fullReg,
      totalWorkedHours: fullReg,
      regularHours: fullReg,
      earlyOvertimeHours: 0,
      weekdayOvertimeHours: 0,
      nightHolidayHours: 0,
      holidayHours: 0,
      holidayOvertimeHours: 0,
      equivalentOvertimeHours: 0,
      overtimePay: 0,
      holidayAndNightPay: 0,
      totalExtraPay: 0,
    };
  }
  if (record.leaveType === 'half_am' || record.leaveType === 'half_pm') {
    const fullReg = getRegularHoursPerDay(settings);
    const halfReg = fullReg / 2;
    if (record.endEpochMillis > record.recognizedStartEpochMillis) {
      const actual = calculateShift(
        record.recognizedStartEpochMillis,
        record.endEpochMillis,
        record.isHoliday,
        record.breakMinutes,
        settings,
        getRecordedBreakSchedule(record),
        precise,
      );
      const combinedHours = halfReg + actual.totalWorkedHours;
      const regularHours = record.isHoliday ? 0 : Math.min(fullReg, combinedHours);
      const totalOvertime = record.isHoliday ? 0 : Math.max(0, combinedHours - fullReg);
      const earlyOvertimeHours = Math.min(actual.earlyOvertimeHours, totalOvertime);
      const weekdayOvertimeHours = Math.max(0, totalOvertime - earlyOvertimeHours);
      const roundPay = precise ? Math.floor : Math.round;
      const overtimePay = record.isHoliday
        ? 0
        : roundPay((earlyOvertimeHours + weekdayOvertimeHours) * settings.hourlyWage * settings.overtimeMultiplier);
      const holidayAndNightPay = actual.holidayAndNightPay;
      const totalExtraPay = overtimePay + holidayAndNightPay;
      const equivalentOvertimeHours =
        settings.hourlyWage > 0 && settings.overtimeMultiplier > 0
          ? totalExtraPay / (settings.hourlyWage * settings.overtimeMultiplier)
          : 0;
      return {
        scheduledRegularHours: fullReg,
        totalWorkedHours: combinedHours,
        regularHours,
        earlyOvertimeHours,
        weekdayOvertimeHours,
        nightHolidayHours: actual.nightHolidayHours,
        holidayHours: actual.holidayHours,
        holidayOvertimeHours: actual.holidayOvertimeHours,
        equivalentOvertimeHours,
        overtimePay,
        holidayAndNightPay,
        totalExtraPay,
      };
    }
    return {
      scheduledRegularHours: fullReg,
      totalWorkedHours: halfReg,
      regularHours: halfReg,
      earlyOvertimeHours: 0,
      weekdayOvertimeHours: 0,
      nightHolidayHours: 0,
      holidayHours: 0,
      holidayOvertimeHours: 0,
      equivalentOvertimeHours: 0,
      overtimePay: 0,
      holidayAndNightPay: 0,
      totalExtraPay: 0,
    };
  }
  return calculateShift(
    record.recognizedStartEpochMillis,
    record.endEpochMillis,
    record.isHoliday,
    record.breakMinutes,
    settings,
    getRecordedBreakSchedule(record),
    precise,
  );
}

export function calculateLiveEarnings(
  recognizedStartMillis: number,
  nowMillis: number,
  isHoliday: boolean,
  settings: SalarySettings,
  projectedShift?: ShiftBreakdown,
): LiveEarningsSnapshot {
  const nowDate = new Date(nowMillis);
  const isNightNow = isNightHour(nowDate.getHours(), settings);
  const nightAdd = settings.nightAddMultiplier;

  if (nowMillis <= recognizedStartMillis) {
    const rec = new Date(recognizedStartMillis);
    const pendingLabel = `출근(${pad2(rec.getHours())}:${pad2(rec.getMinutes())}) 대기 중`;
    return {
      isPendingStart: true,
      totalLiveWon: 0,
      baseAccrued: 0,
      extraAccrued: 0,
      perSecRate: 0,
      currentMultiplier: 0,
      isNightNow,
      modeLabel: pendingLabel,
      progressFraction: 0,
      timerText: '00:00:00',
    };
  }

  // 타이머·누적시간·급여 일치를 위해 휴게 차감 실근무 시간(workedHoursNow) 기준 사용
  const b = projectedShift ?? calculateShift(
    recognizedStartMillis, nowMillis, isHoliday, settings.defaultBreakMinutes, settings,
    settings.defaultBreakMinutes, true,
  );
  const regularCap = getRegularHoursPerDay(settings);
  const workedHoursNow = b.totalWorkedHours;
  const startDateStr = localDateFromMillis(recognizedStartMillis);
  let isOnBreak = false;
  if (settings.useBreakWindow) {
    const lsh = settings.lunchStartHour ?? 12;
    const lsm = settings.lunchStartMinute ?? 0;
    const leh = settings.lunchEndHour ?? 13;
    const lem = settings.lunchEndMinute ?? 0;
    if (!(lsh === leh && lsm === lem)) {
      for (const dayOffset of [-1, 0, 1]) {
        const dStr = dayOffset === 0 ? startDateStr : addDays(startDateStr, dayOffset);
        const wStart = localDateTimeToMillis(dStr, lsh, lsm);
        let wEnd = localDateTimeToMillis(dStr, leh, lem);
        if (wEnd <= wStart) wEnd += 86_400_000;
        if (nowMillis >= wStart && nowMillis < wEnd) {
          isOnBreak = true;
          break;
        }
      }
    }
  }
  const regularStartMillis = localDateTimeToMillis(
    startDateStr,
    settings.regularStartHour,
    settings.regularStartMinute,
  );
  const isEarlyBeforeRegular = !isHoliday && nowMillis < regularStartMillis;

  let currentMult: number;
  let modeLabel: string;

  if (isHoliday) {
    if (workedHoursNow > regularCap) {
      currentMult = settings.holidayOvertimeMultiplier + (isNightNow ? nightAdd : 0);
      modeLabel = isNightNow
        ? `휴일연장+야간 (${currentMult.toFixed(1)}배)`
        : `휴일 연장 (${currentMult.toFixed(1)}배)`;
    } else {
      currentMult = settings.holidayMultiplier + (isNightNow ? nightAdd : 0);
      modeLabel = isNightNow
        ? `휴일+야간 (${currentMult.toFixed(1)}배)`
        : `휴일 근무 (${currentMult.toFixed(1)}배)`;
    }
  } else if (workedHoursNow > regularCap) {
    currentMult = settings.overtimeMultiplier + (isNightNow ? nightAdd : 0);
    const prefix = isEarlyBeforeRegular ? '조출 연장' : '평일 연장';
    modeLabel = isNightNow
      ? `${prefix}+야간 (${currentMult.toFixed(1)}배)`
      : `${prefix} (${currentMult.toFixed(1)}배)`;
  } else {
    currentMult = 1.0 + (isNightNow ? nightAdd : 0);
    const prefix = isEarlyBeforeRegular ? '조출' : '정규';
    modeLabel = isNightNow
      ? `${prefix}+야간 (${currentMult.toFixed(1)}배)`
      : isEarlyBeforeRegular
        ? '조출 근무 (1.0배)'
        : '평일 정규 (1.0배)';
  }

  if (isOnBreak) {
    currentMult = 0;
    modeLabel = '점심·휴게 중';
  }
  const perSecRate = (settings.hourlyWage * currentMult) / 3600.0;
  const baseAccrued = Math.floor(b.regularHours * settings.hourlyWage);
  const extraAccrued = b.totalExtraPay;
  const totalLiveWon = baseAccrued + extraAccrued;
  const progressFraction = regularCap > 0 ? clamp(workedHoursNow / regularCap, 0, 1) : 1;

  const totalSecInt = Math.floor(Math.max(0, Math.round(workedHoursNow * 3_600_000)) / 1000);
  const hh = Math.floor(totalSecInt / 3600);
  const mm = Math.floor((totalSecInt % 3600) / 60);
  const ss = totalSecInt % 60;
  const timerText = `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;

  return {
    isPendingStart: false,
    totalLiveWon,
    baseAccrued,
    extraAccrued,
    perSecRate,
    currentMultiplier: currentMult,
    isNightNow,
    isOnBreak,
    modeLabel,
    progressFraction,
    timerText,
  };
}

export interface SummaryCalcOptions {
  activeStartMillis?: number | null;
  activeIsHoliday?: boolean;
  nowMillis?: number;
  adjustments?: PeriodAdjustment[];
}

export function calculateDailySummary(
  dateStr: string,
  records: WorkRecord[],
  settings: SalarySettings,
  options: SummaryCalcOptions = {},
): DailyPaySummary {
  const activeStartMillis = options.activeStartMillis ?? null;
  const activeIsHoliday = options.activeIsHoliday ?? false;
  const nowMillis = options.nowMillis ?? Date.now();

  const dayRecords = records.filter((r) => recordDate(r) === dateStr);
  const breakdowns = dayRecords.map((record) => calculateRecordShift(record, settings));

  if (activeStartMillis !== null && nowMillis > activeStartMillis) {
    if (localDateFromMillis(activeStartMillis) === dateStr) {
      breakdowns.push(
        calculateShift(
          activeStartMillis,
          nowMillis,
          activeIsHoliday,
          settings.defaultBreakMinutes,
          settings,
        ),
      );
    }
  }

  const hasWork = breakdowns.length > 0;
  const workedHours = breakdowns.reduce((sum, b) => sum + b.totalWorkedHours, 0);
  const earlyHours = breakdowns.reduce((sum, b) => sum + b.earlyOvertimeHours, 0);
  const otHours = breakdowns.reduce((sum, b) => sum + b.weekdayOvertimeHours, 0);
  const holNightHours = breakdowns.reduce(
    (sum, b) => sum + b.holidayHours + b.holidayOvertimeHours,
    0,
  );
  const extraPay = floorToTen(breakdowns.reduce((sum, b) => sum + b.totalExtraPay, 0));
  const dayRegularHours = breakdowns.reduce(
    (hours, b) => b.regularHours > 0 ? Math.max(hours, b.scheduledRegularHours) : hours,
    0,
  );
  const baseForDay = Math.round(settings.hourlyWage * dayRegularHours);

  return {
    date: dateStr,
    hasWork,
    totalWorkedHours: workedHours,
    earlyOvertimeHours: earlyHours,
    weekdayOvertimeHours: otHours,
    holidayAndNightHours: holNightHours,
    dailyBasePay: baseForDay,
    extraPay,
    totalDailyPay: baseForDay + extraPay,
  };
}

export function calculateWeeklySummary(
  referenceDateStr: string,
  records: WorkRecord[],
  settings: SalarySettings,
  options: SummaryCalcOptions = {},
): WeeklyPaySummary {
  const refDate = parseLocalDate(referenceDateStr);
  const dow = refDate.getDay();
  const offsetFromMonday = dow === 0 ? 6 : dow - 1;
  const weekStart = addDays(referenceDateStr, -offsetFromMonday);
  const weekEnd = addDays(weekStart, 6);

  let workDays = 0;
  let totalHours = 0;
  let totalExtraHours = 0;
  let totalBase = 0;
  let totalExtra = 0;

  for (let i = 0; i <= 6; i++) {
    const d = addDays(weekStart, i);
    const daily = calculateDailySummary(d, records, settings, options);
    if (daily.hasWork) {
      workDays++;
      totalHours += daily.totalWorkedHours;
      totalExtraHours +=
        daily.earlyOvertimeHours + daily.weekdayOvertimeHours + daily.holidayAndNightHours;
      totalBase += daily.dailyBasePay;
      totalExtra += daily.extraPay;
    }
  }

  return {
    weekStart,
    weekEnd,
    workDays,
    totalWorkedHours: totalHours,
    totalOvertimeAndHolidayHours: totalExtraHours,
    weeklyBasePay: totalBase,
    weeklyExtraPay: totalExtra,
    totalWeeklyPay: totalBase + totalExtra,
  };
}

export function calculatePeriodSummary(
  records: WorkRecord[],
  period: BillingPeriod,
  settings: SalarySettings,
  options: SummaryCalcOptions = {},
): PeriodSummary {
  const activeStartMillis = options.activeStartMillis ?? null;
  const activeIsHoliday = options.activeIsHoliday ?? false;
  const nowMillis = options.nowMillis ?? Date.now();
  const adjustments = options.adjustments ?? [];

  const filtered = records.filter((r) => isInPeriod(r, period));
  const breakdowns = filtered.map((record) => calculateRecordShift(record, settings));

  let activeDateInPeriod: string | null = null;
  if (activeStartMillis !== null && nowMillis > activeStartMillis) {
    const activeDate = localDateFromMillis(activeStartMillis);
    if (activeDate >= period.startDate && activeDate <= period.endDate) {
      breakdowns.push(
        calculateShift(
          activeStartMillis,
          nowMillis,
          activeIsHoliday,
          settings.defaultBreakMinutes,
          settings,
        ),
      );
      activeDateInPeriod = activeDate;
    }
  }

  const distinctDates = new Set(filtered.map((r) => recordDate(r)));
  if (activeDateInPeriod) distinctDates.add(activeDateInPeriod);

  const totalWorkedHours = breakdowns.reduce((s, b) => s + b.totalWorkedHours, 0);
  const earlyOvertimeHours = breakdowns.reduce((s, b) => s + b.earlyOvertimeHours, 0);
  const weekdayOvertimeHours = breakdowns.reduce((s, b) => s + b.weekdayOvertimeHours, 0);
  const nightHolidayHours = breakdowns.reduce((s, b) => s + b.nightHolidayHours, 0);
  const holidayHours = breakdowns.reduce((s, b) => s + b.holidayHours, 0);
  const holidayOvertimeHours = breakdowns.reduce((s, b) => s + b.holidayOvertimeHours, 0);
  const equivalentOvertimeHours = breakdowns.reduce((s, b) => s + b.equivalentOvertimeHours, 0);

  const rawOvertimePay =
    (earlyOvertimeHours + weekdayOvertimeHours) *
    settings.hourlyWage *
    settings.overtimeMultiplier;
  const rawHolidayAndNightPay =
    holidayHours * settings.hourlyWage * settings.holidayMultiplier +
    holidayOvertimeHours * settings.hourlyWage * settings.holidayOvertimeMultiplier +
    nightHolidayHours * settings.hourlyWage * settings.nightAddMultiplier;
  const overtimePay = floorToTen(rawOvertimePay);
  const holidayAndNightPay = floorToTen(rawHolidayAndNightPay);
  const totalExtraPay = overtimePay + holidayAndNightPay;

  const periodAdjustments = adjustments.filter((a) => a.periodKey === period.key);
  const taxableBonuses = periodAdjustments
    .filter((a) => a.amount > 0 && a.isTaxable)
    .reduce((s, a) => s + a.amount, 0);
  const nonTaxableBonuses = periodAdjustments
    .filter((a) => a.amount > 0 && !a.isTaxable)
    .reduce((s, a) => s + a.amount, 0);
  const bonusAndExtraAllowance = taxableBonuses + nonTaxableBonuses;
  const extraDeduction = periodAdjustments
    .filter((a) => a.amount < 0)
    .reduce((s, a) => s + -a.amount, 0);

  const fixedBaseTotal = getFixedBaseTotal(settings);
  const regularHoursTotal = breakdowns.reduce((s, b) => s + b.regularHours, 0);
  const hourlyOnlyBase = fixedBaseTotal === 0 && settings.hourlyWage > 0
    ? Math.round(regularHoursTotal * settings.hourlyWage)
    : 0;
  const baseForPeriod = fixedBaseTotal > 0 ? fixedBaseTotal : hourlyOnlyBase;
  const grossPay = baseForPeriod + totalExtraPay + bonusAndExtraAllowance;
  const taxableGross = Math.max(0, grossPay - settings.nonTaxableMonthly - nonTaxableBonuses);

  let healthBase: number;
  let healthLtc: number;
  let pension: number;
  if (settings.useAutoInsurance) {
    const insBase = Math.max(0, baseForPeriod - settings.nonTaxableMonthly);
    if (insBase > 0) {
      // 2026년 4대보험 요율 (국민연금 4.75%·하한41만/상한659만 천원절사, 건보 3.595%·상하한, 장기요양 13.14%)
      const pensionBase = Math.floor(clamp(insBase, 410_000, 6_590_000) / 1_000) * 1_000;
      pension = floorToTen(pensionBase * 0.0475);
      healthBase = clamp(floorToTen(insBase * 0.03595), 10_080, 4_591_740);
      healthLtc = floorToTen(healthBase * 0.1314);
    } else {
      pension = 0;
      healthBase = 0;
      healthLtc = 0;
    }
  } else {
    const rawInsSum = settings.healthInsuranceBase + settings.healthInsuranceLongTerm + settings.nationalPension;
    if (fixedBaseTotal === 0 && rawInsSum > grossPay) {
      const insScale = grossPay > 0 ? grossPay / rawInsSum : 0;
      healthBase = floorToTen(settings.healthInsuranceBase * insScale);
      healthLtc = floorToTen(settings.healthInsuranceLongTerm * insScale);
      pension = floorToTen(settings.nationalPension * insScale);
    } else {
      healthBase = settings.healthInsuranceBase;
      healthLtc = settings.healthInsuranceLongTerm;
      pension = settings.nationalPension;
    }
  }

  const employmentInsurance = floorToTen(taxableGross * settings.employmentInsuranceRate);
  const incomeTax = settings.useSimplifiedTaxTable
    ? calculateNtsSimplifiedIncomeTax(
        taxableGross,
        settings.dependentsCount,
        settings.children8to20Count,
        settings.taxWithholdingPercent,
        settings.taxCalibrationFactor,
      )
    : floorToTen(taxableGross * settings.incomeTaxRate);
  const localIncomeTax = floorToTen(incomeTax * 0.1);

  const rawTotalDeduction =
    incomeTax +
    localIncomeTax +
    healthBase +
    healthLtc +
    pension +
    employmentInsurance +
    settings.unionFee +
    extraDeduction;
  const totalDeduction = fixedBaseTotal === 0 ? Math.min(grossPay, rawTotalDeduction) : rawTotalDeduction;

  const netPay = grossPay - totalDeduction;

  return {
    period,
    workDays: distinctDates.size,
    totalWorkedHours,
    earlyOvertimeHours,
    weekdayOvertimeHours,
    nightHolidayHours,
    holidayHours,
    holidayOvertimeHours,
    equivalentOvertimeHours,
    baseSalary: settings.baseSalary,
    preservationAllowance: settings.preservationAllowance,
    overtimePay,
    holidayAndNightPay,
    totalExtraPay,
    bonusAndExtraAllowance,
    nonTaxableBonuses,
    extraDeduction,
    grossPay,
    taxableGross,
    incomeTax,
    localIncomeTax,
    healthInsuranceBase: healthBase,
    healthInsuranceLongTerm: healthLtc,
    nationalPension: pension,
    employmentInsurance,
    unionFee: settings.unionFee,
    totalDeduction,
    netPay,
  };
}
