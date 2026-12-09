/**
 * 사용자 급여 및 근무 기준 설정값 (배포용 기본값은 개인 수치 없이 0원으로 시작)
 * - Android v1.3.0 SalaryModels.kt 및 schemaVersion: 2 JSON 백업과 100% 호환
 */
export interface SalarySettings {
  isConfigured: boolean;
  annualSalary: number;
  annualDivisor: number;
  periodStartDay: number;
  baseSalary: number;
  preservationAllowance: number;
  hourlyWage: number;
  nonTaxableMonthly: number;
  regularStartHour: number;
  regularStartMinute: number;
  earlyDeadlineHour: number;
  earlyDeadlineMinute: number;
  // 점심 휴게 60분을 기준으로 입력한 하루 기본 근무시간.
  regularHoursPerDay: number;
  // 점심·오전·오후 무급 휴게 합계. 저장된 기록은 각자의 breakMinutes를 사용합니다.
  defaultBreakMinutes: number;
  morningBreakMinutes: number;
  afternoonBreakMinutes: number;
  useBreakWindow?: boolean;
  lunchStartHour?: number;
  lunchStartMinute?: number;
  lunchEndHour?: number;
  lunchEndMinute?: number;
  accentColor?: string;
  secondaryTextColor?: string;
  workingDaysPerMonthForDailyView: number;
  enableClockInSnap: boolean;
  clockInUnitMinutes: number;
  clockOutUnitMinutes: number;
  clockOutRangeMinutes: number;
  promptOnManualClockOut: boolean;
  overtimeMultiplier: number;
  holidayMultiplier: number;
  holidayOvertimeMultiplier: number;
  nightAddMultiplier: number;
  nightStartHour: number;
  nightEndHour: number;
  useSimplifiedTaxTable: boolean;
  dependentsCount: number;
  children8to20Count: number;
  taxWithholdingPercent: number;
  taxCalibrationFactor: number;
  useAutoInsurance: boolean;
  healthInsuranceBase: number;
  healthInsuranceLongTerm: number;
  nationalPension: number;
  unionFee: number;
  employmentInsuranceRate: number;
  incomeTaxRate: number;
}

export function createDefaultSalarySettings(): SalarySettings {
  return {
    isConfigured: false,
    annualSalary: 0,
    annualDivisor: 12,
    periodStartDay: 16,
    baseSalary: 0,
    preservationAllowance: 0,
    hourlyWage: 0,
    nonTaxableMonthly: 0,
    regularStartHour: 8,
    regularStartMinute: 30,
    earlyDeadlineHour: 7,
    earlyDeadlineMinute: 30,
    regularHoursPerDay: 8.0,
    defaultBreakMinutes: 60,
    morningBreakMinutes: 0,
    afternoonBreakMinutes: 0,
    useBreakWindow: false,
    lunchStartHour: 12,
    lunchStartMinute: 0,
    lunchEndHour: 13,
    lunchEndMinute: 0,
    accentColor: '#34d399',
    secondaryTextColor: '#a3a9b5',
    workingDaysPerMonthForDailyView: 21,
    enableClockInSnap: true,
    clockInUnitMinutes: 30,
    clockOutUnitMinutes: 15,
    clockOutRangeMinutes: 30,
    promptOnManualClockOut: true,
    overtimeMultiplier: 1.5,
    holidayMultiplier: 1.5,
    holidayOvertimeMultiplier: 2.0,
    nightAddMultiplier: 0.5,
    nightStartHour: 22,
    nightEndHour: 6,
    useSimplifiedTaxTable: true,
    dependentsCount: 1,
    children8to20Count: 0,
    taxWithholdingPercent: 100,
    taxCalibrationFactor: 1.0,
    useAutoInsurance: true,
    healthInsuranceBase: 0,
    healthInsuranceLongTerm: 0,
    nationalPension: 0,
    unionFee: 0,
    employmentInsuranceRate: 0.009,
    incomeTaxRate: 0,
  };
}

export function getFixedBaseTotal(settings: SalarySettings): number {
  return settings.baseSalary + settings.preservationAllowance;
}

export function getRegularHoursPerDay(
  settings: SalarySettings,
  scheduledBreakMinutes = settings.defaultBreakMinutes,
): number {
  return Math.max(0, settings.regularHoursPerDay + (60 - scheduledBreakMinutes) / 60);
}

export interface PayslipCalibrationInput {
  annualSalary: number;
  annualDivisor: number;
  grossPay: number;
  totalDeduction: number;
  baseSalary: number;
  preservationAllowance: number;
  overtimePay: number;
  holidayPay?: number;
  nightPay?: number;
  overtimeHours: number;
  nightHours: number;
  holidayHours: number;
  holidayOvertimeHours: number;
  incomeTax: number;
  localIncomeTax: number;
  dependentsCount: number;
  children8to20Count: number;
  healthInsuranceBase: number;
  healthInsuranceLongTerm: number;
  nationalPension: number;
  employmentInsurance: number;
  unionFee: number;
  nonTaxableMonthly: number;
}

export function getPayslipExtraPay(input: Pick<PayslipCalibrationInput, 'overtimePay' | 'holidayPay' | 'nightPay'>): number {
  return Math.max(0, input.overtimePay) + Math.max(0, input.holidayPay ?? 0) + Math.max(0, input.nightPay ?? 0);
}

export function createEmptyCalibrationInput(settings?: SalarySettings): PayslipCalibrationInput {
  const s = settings ?? createDefaultSalarySettings();
  return {
    annualSalary: s.annualSalary,
    annualDivisor: s.annualDivisor,
    grossPay: 0,
    totalDeduction: 0,
    baseSalary: s.baseSalary,
    preservationAllowance: s.preservationAllowance,
    overtimePay: 0,
    overtimeHours: 0,
    nightHours: 0,
    holidayHours: 0,
    holidayOvertimeHours: 0,
    incomeTax: 0,
    localIncomeTax: 0,
    dependentsCount: s.dependentsCount,
    children8to20Count: s.children8to20Count,
    healthInsuranceBase: s.healthInsuranceBase,
    healthInsuranceLongTerm: s.healthInsuranceLongTerm,
    nationalPension: s.nationalPension,
    employmentInsurance: 0,
    unionFee: s.unionFee,
    nonTaxableMonthly: s.nonTaxableMonthly,
  };
}

export interface PayslipCalibrationResult {
  derivedSettings: SalarySettings;
  contractMonthlyBase: number;
  payslipFixedBase: number;
  contractVsPayslipDiff: number;
  grossCheckDiff: number;
  deductionCheckDiff: number;
  weightedExtraHours: number;
  derivedHourlyWage: number;
  usedOvertimeReverseCalc: boolean;
  matchedWithholdingPercent: number;
  taxCalibrationFactor: number;
  detectedEmploymentRate: number;
  payslipActualNetPay: number;
  simulatedLastMonthGross: number;
  simulatedLastMonthDeduction: number;
  simulatedLastMonthNetPay: number;
  simulatedNetPayDiff: number;
  zeroOvertimeGrossPay: number;
  halfMonthBonusGrossPay: number;
  zeroOvertimeNetPay: number;
  halfMonthBonusNetPay: number;
  warnings: string[];
}

export interface PeriodAdjustment {
  id: string;
  periodKey: string;
  label: string;
  amount: number;
  isTaxable: boolean;
}

export interface LiveEarningsSnapshot {
  isPendingStart: boolean;
  totalLiveWon: number;
  baseAccrued: number;
  extraAccrued: number;
  perSecRate: number;
  currentMultiplier: number;
  isNightNow: boolean;
  isOnBreak?: boolean;
  modeLabel: string;
  progressFraction: number;
  timerText: string;
}

export type LeaveType = 'none' | 'annual' | 'half_am' | 'half_pm';

export interface WorkRecord {
  id: string;
  rawStartEpochMillis: number;
  recognizedStartEpochMillis: number;
  endEpochMillis: number;
  isHoliday: boolean;
  breakMinutes: number;
  scheduledBreakMinutes?: number;
  leaveType?: LeaveType;
  memo: string;
}

export function getRecordedBreakSchedule(record: WorkRecord): number {
  // Older manual records may have less than an hour of actual break time.
  return record.scheduledBreakMinutes ?? Math.max(60, record.breakMinutes);
}

export interface ActiveSession {
  rawStartEpochMillis: number;
  recognizedStartEpochMillis: number;
  isHoliday: boolean;
}

export interface ShiftBreakdown {
  scheduledRegularHours: number;
  totalWorkedHours: number;
  regularHours: number;
  earlyOvertimeHours: number;
  weekdayOvertimeHours: number;
  nightHolidayHours: number;
  holidayHours: number;
  holidayOvertimeHours: number;
  equivalentOvertimeHours: number;
  overtimePay: number;
  holidayAndNightPay: number;
  totalExtraPay: number;
}

export interface BillingPeriod {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  key: string;       // startDate
}

export interface DailyPaySummary {
  date: string;
  hasWork: boolean;
  totalWorkedHours: number;
  earlyOvertimeHours: number;
  weekdayOvertimeHours: number;
  holidayAndNightHours: number;
  dailyBasePay: number;
  extraPay: number;
  totalDailyPay: number;
}

export interface WeeklyPaySummary {
  weekStart: string;
  weekEnd: string;
  workDays: number;
  totalWorkedHours: number;
  totalOvertimeAndHolidayHours: number;
  weeklyBasePay: number;
  weeklyExtraPay: number;
  totalWeeklyPay: number;
}

export interface PeriodSummary {
  period: BillingPeriod;
  workDays: number;
  totalWorkedHours: number;
  earlyOvertimeHours: number;
  weekdayOvertimeHours: number;
  nightHolidayHours: number;
  holidayHours: number;
  holidayOvertimeHours: number;
  equivalentOvertimeHours: number;
  baseSalary: number;
  preservationAllowance: number;
  overtimePay: number;
  holidayAndNightPay: number;
  totalExtraPay: number;
  bonusAndExtraAllowance: number;
  nonTaxableBonuses: number;
  extraDeduction: number;
  grossPay: number;
  taxableGross: number;
  incomeTax: number;
  localIncomeTax: number;
  healthInsuranceBase: number;
  healthInsuranceLongTerm: number;
  nationalPension: number;
  employmentInsurance: number;
  unionFee: number;
  totalDeduction: number;
  netPay: number;
}

/**
 * 로컬 저장소 및 Android 브리지 동기화용 통합 상태 스냅샷 (schemaVersion: 2 호환)
 */
export interface AppStateSnapshot {
  schemaVersion: 2;
  updatedAtMillis: number;
  settings: SalarySettings;
  records: WorkRecord[];
  adjustments: PeriodAdjustment[];
  activeSession: ActiveSession | null;
}
