import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  calculateDailySummary,
  calculateLiveEarnings,
  calculateNtsSimplifiedIncomeTax,
  calculatePeriodSummary,
  calculateRecordShift,
  calculateShift,
  calculateWeeklySummary,
  calibrateFromContractAndPayslip,
  computeClockOutOptions,
  deriveFromAnnualSalary,
  floorToTen,
  getBillingPeriod,
  localDateTimeToMillis,
  reverseCalculateHourlyWage,
  snapClockInMillis,
} from '../domain/calculator';
import {
  type PayslipCalibrationInput,
  type PeriodAdjustment,
  type SalarySettings,
  type WorkRecord,
  createDefaultSalarySettings,
  createEmptyCalibrationInput,
} from '../domain/models';
import {
  createInitialAppState,
  parseStateJson,
  serializeStateJson,
} from '../storage/stateStore';

// 테스트 전용 범용 가상 설정 (실제 개인 명세서 수치 없음)
const sampleSettings: SalarySettings = {
  ...createDefaultSalarySettings(),
  isConfigured: true,
  annualSalary: 39_000_000,
  annualDivisor: 13,
  baseSalary: 3_000_000,
  preservationAllowance: 0,
  hourlyWage: 14_354.07,
  useSimplifiedTaxTable: true,
  dependentsCount: 1,
  taxWithholdingPercent: 100,
  useAutoInsurance: true,
};

function snapHM(h: number, m: number): [number, number] {
  const raw = localDateTimeToMillis('2026-12-02', h, m);
  const snapped = snapClockInMillis(raw, false, sampleSettings);
  const dt = new Date(snapped);
  return [dt.getHours(), dt.getMinutes()];
}

describe('SalaryCalculator v1.3.0 Core Engine Parity', () => {
  it('default settings contain no personal salary data (0원 시작)', () => {
    const d = createDefaultSalarySettings();
    expect(d.isConfigured).toBe(false);
    expect(d.annualSalary).toBe(0);
    expect(d.baseSalary).toBe(0);
    expect(d.preservationAllowance).toBe(0);
    expect(d.hourlyWage).toBe(0);
    expect(d.healthInsuranceBase).toBe(0);
    expect(d.nationalPension).toBe(0);
    expect(d.taxCalibrationFactor).toBe(1.0);
    expect(d.useSimplifiedTaxTable).toBe(true);
    expect(d.useAutoInsurance).toBe(true);
  });

  it('matches early arrival auto-snap rules', () => {
    expect(snapHM(7, 31)).toEqual([8, 30]);
    expect(snapHM(8, 5)).toEqual([8, 30]);
    expect(snapHM(8, 25)).toEqual([8, 30]);
    expect(snapHM(8, 30)).toEqual([8, 30]);

    expect(snapHM(7, 1)).toEqual([7, 30]);
    expect(snapHM(7, 5)).toEqual([7, 30]);
    expect(snapHM(7, 30)).toEqual([7, 30]);

    expect(snapHM(6, 40)).toEqual([7, 0]);
    expect(snapHM(6, 10)).toEqual([6, 30]);
  });

  it('computes weekday overtime and night stacking without dinner break', () => {
    const r = calculateShift(
      localDateTimeToMillis('2026-12-02', 7, 30),
      localDateTimeToMillis('2026-12-02', 23, 30),
      false,
      60,
      sampleSettings,
    );

    expect(r.totalWorkedHours).toBeCloseTo(15.0, 2);
    expect(r.regularHours).toBeCloseTo(8.0, 2);
    expect(r.earlyOvertimeHours).toBeCloseTo(1.0, 2);
    expect(r.weekdayOvertimeHours).toBeCloseTo(6.0, 2);
    expect(r.nightHolidayHours).toBeCloseTo(1.5, 2);

    const expectedOt = Math.round(7.0 * sampleSettings.hourlyWage * 1.5);
    const expectedNight = Math.round(1.5 * sampleSettings.hourlyWage * 0.5);
    expect(r.overtimePay).toBe(expectedOt);
    expect(r.holidayAndNightPay).toBe(expectedNight);
  });

  it('computes holiday overtime and night stacking up to 2.5x', () => {
    const r = calculateShift(
      localDateTimeToMillis('2026-12-05', 8, 30),
      localDateTimeToMillis('2026-12-05', 23, 30),
      true,
      60,
      sampleSettings,
    );

    expect(r.totalWorkedHours).toBeCloseTo(14.0, 2);
    expect(r.holidayHours).toBeCloseTo(8.0, 2);
    expect(r.holidayOvertimeHours).toBeCloseTo(6.0, 2);
    expect(r.nightHolidayHours).toBeCloseTo(1.5, 2);

    const expected = Math.round(
      8.0 * sampleSettings.hourlyWage * 1.5 +
        6.0 * sampleSettings.hourlyWage * 2.0 +
        1.5 * sampleSettings.hourlyWage * 0.5,
    );
    expect(r.overtimePay).toBe(0);
    expect(r.holidayAndNightPay).toBe(expected);
  });

  it('applies short shift break exceptions', () => {
    expect(
      calculateShift(
        localDateTimeToMillis('2026-12-02', 8, 30),
        localDateTimeToMillis('2026-12-02', 11, 30),
        false,
        60,
        sampleSettings,
      ).totalWorkedHours,
    ).toBeCloseTo(3.0, 2);

    expect(
      calculateShift(
        localDateTimeToMillis('2026-12-02', 8, 30),
        localDateTimeToMillis('2026-12-02', 14, 30),
        false,
        60,
        sampleSettings,
      ).totalWorkedHours,
    ).toBeCloseTo(5.5, 2);

    expect(
      calculateShift(
        localDateTimeToMillis('2026-12-02', 8, 30),
        localDateTimeToMillis('2026-12-02', 17, 30),
        false,
        60,
        sampleSettings,
      ).totalWorkedHours,
    ).toBeCloseTo(8.0, 2);
  });

  it('applies 90 minutes of unpaid breaks to full shifts and keeps the short-shift rule', () => {
    const settings = { ...sampleSettings, defaultBreakMinutes: 90, morningBreakMinutes: 15, afternoonBreakMinutes: 15 };
    const day = '2026-12-02';
    const start = localDateTimeToMillis(day, 8, 30);
    const nightStart = localDateTimeToMillis(day, 22, 0);
    const nightEnd = localDateTimeToMillis('2026-12-03', 7, 0);
    expect(calculateShift(start, localDateTimeToMillis(day, 17, 30), false, 90, settings).totalWorkedHours).toBe(7.5);
    expect(calculateShift(nightStart, nightEnd, false, 90, settings).totalWorkedHours).toBe(7.5);
    expect(calculateLiveEarnings(nightStart, nightEnd, false, settings).progressFraction).toBe(1);
    expect(calculateShift(start, localDateTimeToMillis(day, 14, 30), false, 90, settings).totalWorkedHours).toBe(5.5);
    expect(calculateShift(start, localDateTimeToMillis(day, 17, 30), false, 60, settings).totalWorkedHours).toBe(8);
  });

  it('uses the saved break schedule for regular pay, OT and period pay', () => {
    const settings = { ...sampleSettings, hourlyWage: 10_000, defaultBreakMinutes: 90 };
    const day = '2026-12-02';
    const start = localDateTimeToMillis(day, 8, 30);
    const record: WorkRecord = {
      id: 'full-shift',
      rawStartEpochMillis: start,
      recognizedStartEpochMillis: start,
      endEpochMillis: localDateTimeToMillis(day, 18, 30),
      isHoliday: false,
      breakMinutes: 90,
      memo: '',
    };
    expect(calculateRecordShift(record, settings)).toMatchObject({
      totalWorkedHours: 8.5, regularHours: 7.5, weekdayOvertimeHours: 1, overtimePay: 15_000,
    });
    expect(calculateRecordShift({ ...record, breakMinutes: 60 }, settings).regularHours).toBe(8);
    expect(calculateRecordShift({ ...record, breakMinutes: 120, scheduledBreakMinutes: 90 }, settings))
      .toMatchObject({ totalWorkedHours: 8, regularHours: 7.5, weekdayOvertimeHours: 0.5 });
    const savedDay = calculateDailySummary(day, [record], settings);
    expect(savedDay).toMatchObject({ dailyBasePay: 75_000, totalDailyPay: 90_000 });
    const live = calculateLiveEarnings(start, record.endEpochMillis, false, settings);
    expect(live).toMatchObject({ baseAccrued: 75_000, extraAccrued: 15_000, totalLiveWon: 90_000 });
    const period = calculatePeriodSummary([record], getBillingPeriod(day, 16), settings);
    expect(period).toMatchObject({ totalWorkedHours: 8.5, overtimePay: 15_000 });
    expect(period.grossPay).toBe(settings.baseSalary + settings.preservationAllowance + 15_000);
  });

  it('derives annual salary (÷12/÷13) and reverse hourly wage', () => {
    const d12 = deriveFromAnnualSalary(36_000_000, 12);
    expect(d12.monthlyBase).toBe(3_000_000);
    expect(d12.hourlyWage).toBeCloseTo(14_354.07, 2);

    const d13 = deriveFromAnnualSalary(39_000_000, 13);
    expect(d13.monthlyBase).toBe(3_000_000);

    expect(reverseCalculateHourlyWage(300_000, 20.0, 1.5)).toBeCloseTo(10_000.0, 2);
  });

  it('matches 2026 NTS simplified income tax brackets and options', () => {
    expect(calculateNtsSimplifiedIncomeTax(4_265_000, 1, 0, 100)).toBe(230_670);
    expect(calculateNtsSimplifiedIncomeTax(4_265_000, 2, 0, 100)).toBe(202_460);
    expect(calculateNtsSimplifiedIncomeTax(4_265_000, 3, 0, 100)).toBe(141_380);

    const base100 = calculateNtsSimplifiedIncomeTax(3_400_000, 1, 0, 100);
    const rate80 = calculateNtsSimplifiedIncomeTax(3_400_000, 1, 0, 80);
    const rate120 = calculateNtsSimplifiedIncomeTax(3_400_000, 1, 0, 120);
    expect(base100).toBeGreaterThanOrEqual(110_000);
    expect(base100).toBeLessThanOrEqual(120_000);
    expect(rate80).toBeLessThan(base100);
    expect(base100).toBeLessThan(rate120);

    const withChild = calculateNtsSimplifiedIncomeTax(4_265_000, 3, 1, 100);
    expect(withChild).toBe(floorToTen(141_380 - 20_830));
  });

  it('calibrates contract + 5-block payslip wizard with 0-won diff', () => {
    const expectedTax100 = calculateNtsSimplifiedIncomeTax(3_576_000, 1, 0, 100);
    const expectedLocal = floorToTen(expectedTax100 * 0.1);
    const expectedEmp = floorToTen(3_576_000 * 0.009);
    const totalDed =
      expectedTax100 + expectedLocal + 110_000 + 14_000 + 135_000 + expectedEmp + 5_000;

    const input: PayslipCalibrationInput = {
      ...createEmptyCalibrationInput(),
      annualSalary: 39_000_000,
      annualDivisor: 13,
      grossPay: 3_576_000,
      totalDeduction: totalDed,
      baseSalary: 2_250_000,
      preservationAllowance: 750_000,
      overtimePay: 576_000,
      overtimeHours: 20.0,
      nightHours: 4.0,
      holidayHours: 8.0,
      holidayOvertimeHours: 2.0,
      incomeTax: expectedTax100,
      localIncomeTax: expectedLocal,
      dependentsCount: 1,
      children8to20Count: 0,
      healthInsuranceBase: 110_000,
      healthInsuranceLongTerm: 14_000,
      nationalPension: 135_000,
      employmentInsurance: expectedEmp,
      unionFee: 5_000,
    };

    const res = calibrateFromContractAndPayslip(input);
    expect(res.contractMonthlyBase).toBe(3_000_000);
    expect(res.payslipFixedBase).toBe(3_000_000);
    expect(res.contractVsPayslipDiff).toBe(0);
    expect(res.weightedExtraHours).toBeCloseTo(48.0, 3);
    expect(res.derivedHourlyWage).toBeCloseTo(12_000.0, 2);
    expect(res.usedOvertimeReverseCalc).toBe(true);
    expect(res.matchedWithholdingPercent).toBe(100);
    expect(res.taxCalibrationFactor).toBeCloseTo(1.0, 4);
    expect(res.simulatedNetPayDiff).toBe(0);
    expect(res.zeroOvertimeNetPay).toBeLessThan(res.simulatedLastMonthNetPay);
    expect(res.halfMonthBonusNetPay).toBeGreaterThan(res.zeroOvertimeNetPay);
    expect(res.warnings).toHaveLength(0);
  });

  it('treats itemized overtime, holiday and night allowances like the legacy combined payment', () => {
    const input = {
      ...createEmptyCalibrationInput(),
      baseSalary: 2_090_000,
      preservationAllowance: 410_000,
      grossPay: 2_800_000,
      overtimeHours: 12,
      holidayHours: 4,
      nightHours: 2,
    };
    const split = { overtimePay: 216_000, holidayPay: 72_000, nightPay: 12_000 };
    const result = calibrateFromContractAndPayslip({ ...input, ...split });
    expect(result).toEqual(calibrateFromContractAndPayslip({ ...input, overtimePay: 300_000 }));
    expect(result.usedOvertimeReverseCalc).toBe(true);
    expect(result.derivedHourlyWage).toBe(12_000);
    expect(result.grossCheckDiff).toBe(0);
    expect(calibrateFromContractAndPayslip({ ...input, ...split, grossPay: 0 }))
      .toEqual(calibrateFromContractAndPayslip({ ...input, overtimePay: 300_000, grossPay: 0 }));
    expect(calibrateFromContractAndPayslip({ ...input, ...split, baseSalary: 0, preservationAllowance: 0 })
      .payslipFixedBase).toBe(2_500_000);
  });

  it.each([
    [{ holidayPay: 72_000, holidayHours: 4 }],
    [{ nightPay: 12_000, nightHours: 2 }],
  ])('can derive the rate from a single holiday or night allowance', (allowance) => {
    const result = calibrateFromContractAndPayslip({
      ...createEmptyCalibrationInput(),
      ...allowance,
    });
    expect(result.usedOvertimeReverseCalc).toBe(true);
    expect(result.derivedHourlyWage).toBe(12_000);
  });

  it.each([
    [2_090_000, 410_000, 0, 0, 0, 11_961.72],
    [2_090_000, 410_000, 200_000, 0, 0, 11_004.78],
    [2_090_000, 410_000, 0, 120_000, 0, 11_961.72],
    [2_090_000, 410_000, 0, 0, 10, 11_961.72],
    [2_090_000, 0, 0, 0, 0, 10_000],
    [0, 410_000, 0, 0, 0, 1_961.72],
    [0, 410_000, 420_000, 0, 0, 0],
  ])('uses the fixed wage total for the 209-hour fallback (%i, %i, %i, %i, %i)', (
    baseSalary, preservationAllowance, nonTaxableMonthly, overtimePay, overtimeHours, expected,
  ) => {
    const res = calibrateFromContractAndPayslip({
      ...createEmptyCalibrationInput(),
      baseSalary,
      preservationAllowance,
      nonTaxableMonthly,
      overtimePay,
      overtimeHours,
    });
    expect(res.usedOvertimeReverseCalc).toBe(false);
    expect(res.payslipFixedBase).toBe(baseSalary + preservationAllowance);
    expect(res.derivedHourlyWage).toBe(expected);
    expect(res.derivedSettings.hourlyWage).toBe(expected);
  });

  it('detects tax calibration factor and contract mismatch warnings', () => {
    const base120 = calculateNtsSimplifiedIncomeTax(4_000_000, 1, 0, 120);
    const customTax = floorToTen(base120 * 0.95);
    const customLocal = floorToTen(customTax * 0.1);
    const emp = floorToTen(4_000_000 * 0.009);
    const totalDed = customTax + customLocal + 140_000 + 18_000 + 180_000 + emp;

    const input: PayslipCalibrationInput = {
      ...createEmptyCalibrationInput(),
      annualSalary: 40_000_000,
      annualDivisor: 12,
      grossPay: 4_000_000,
      totalDeduction: totalDed,
      baseSalary: 3_200_000,
      preservationAllowance: 0,
      overtimePay: 800_000,
      overtimeHours: 40.0,
      incomeTax: customTax,
      localIncomeTax: customLocal,
      dependentsCount: 1,
      healthInsuranceBase: 140_000,
      healthInsuranceLongTerm: 18_000,
      nationalPension: 180_000,
      employmentInsurance: emp,
    };

    const res = calibrateFromContractAndPayslip(input);
    expect(res.matchedWithholdingPercent).toBe(120);
    expect(res.taxCalibrationFactor).toBeGreaterThanOrEqual(0.93);
    expect(res.taxCalibrationFactor).toBeLessThanOrEqual(0.97);
    expect(Math.abs(res.simulatedNetPayDiff)).toBeLessThanOrEqual(20);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('handles period bonus adjustments and auto insurance', () => {
    const period = getBillingPeriod('2026-12-02', 16, 0);
    const bonus: PeriodAdjustment = {
      id: 'b1',
      periodKey: period.key,
      label: '명절 상여 (0.5개월)',
      amount: 1_500_000,
      isTaxable: true,
    };
    const normal = calculatePeriodSummary([], period, sampleSettings);
    const withBonus = calculatePeriodSummary([], period, sampleSettings, {
      adjustments: [bonus],
    });

    expect(normal.grossPay).toBe(3_000_000);
    expect(withBonus.grossPay).toBe(4_500_000);
    expect(withBonus.bonusAndExtraAllowance).toBe(1_500_000);
    expect(withBonus.incomeTax).toBeGreaterThan(normal.incomeTax);
    expect(withBonus.netPay).toBeGreaterThan(normal.netPay);
  });

  it('maintains monotonic live ticker rates and Option-A daily/weekly base pay', () => {
    const day = '2026-11-30';
    const start = localDateTimeToMillis(day, 8, 30);

    const t1 = calculateLiveEarnings(start, localDateTimeToMillis(day, 10, 0), false, sampleSettings);
    const t2 = calculateLiveEarnings(start, localDateTimeToMillis(day, 19, 0), false, sampleSettings);
    const t3 = calculateLiveEarnings(start, localDateTimeToMillis(day, 22, 30), false, sampleSettings);
    const t4 = calculateLiveEarnings(start, localDateTimeToMillis(day, 22, 30), true, sampleSettings);

    expect(t1.perSecRate).toBeLessThan(t2.perSecRate);
    expect(t2.perSecRate).toBeLessThan(t3.perSecRate);
    expect(t3.perSecRate).toBeLessThan(t4.perSecRate);

    const records: WorkRecord[] = [
      {
        id: 'r1',
        rawStartEpochMillis: start,
        recognizedStartEpochMillis: start,
        endEpochMillis: localDateTimeToMillis(day, 17, 30),
        isHoliday: false,
        breakMinutes: 60,
        memo: '',
      },
    ];
    const daily = calculateDailySummary(day, records, sampleSettings);
    const weekly = calculateWeeklySummary(day, records, sampleSettings);
    const expectedBase = Math.round(sampleSettings.hourlyWage * 8.0);
    expect(daily.dailyBasePay).toBe(expectedBase);
    expect(weekly.weeklyBasePay).toBe(expectedBase);
  });

  it('passes shared/parity-vectors.json cross-engine parity vectors', () => {
    const raw = readFileSync(resolve(__dirname, '../../../shared/parity-vectors.json'), 'utf8');
    const vectors = JSON.parse(raw);

    for (const v of vectors.ntsTaxVectors) {
      const actual = calculateNtsSimplifiedIncomeTax(
        v.monthlyTaxableWon,
        v.dependents,
        v.children,
        v.withholdingPct,
        v.calibration,
      );
      expect(actual).toBe(v.expectedTax);
    }

    for (const s of vectors.snapVectors) {
      expect(snapHM(s.rawHour, s.rawMinute)).toEqual([s.expectedHour, s.expectedMinute]);
    }

    const wv = vectors.wizardVector;
    const tax = calculateNtsSimplifiedIncomeTax(wv.grossPay, wv.dependentsCount, wv.children8to20Count, 100);
    const local = floorToTen(tax * 0.1);
    const emp = floorToTen(wv.grossPay * 0.009);
    const totalDed =
      tax +
      local +
      wv.healthInsuranceBase +
      wv.healthInsuranceLongTerm +
      wv.nationalPension +
      emp +
      wv.unionFee;

    const wizRes = calibrateFromContractAndPayslip({
      ...createEmptyCalibrationInput(),
      annualSalary: wv.annualSalary,
      annualDivisor: wv.annualDivisor,
      grossPay: wv.grossPay,
      totalDeduction: totalDed,
      baseSalary: wv.baseSalary,
      preservationAllowance: wv.preservationAllowance,
      overtimePay: wv.overtimePay,
      overtimeHours: wv.overtimeHours,
      nightHours: wv.nightHours,
      holidayHours: wv.holidayHours,
      holidayOvertimeHours: wv.holidayOvertimeHours,
      incomeTax: tax,
      localIncomeTax: local,
      dependentsCount: wv.dependentsCount,
      children8to20Count: wv.children8to20Count,
      healthInsuranceBase: wv.healthInsuranceBase,
      healthInsuranceLongTerm: wv.healthInsuranceLongTerm,
      nationalPension: wv.nationalPension,
      employmentInsurance: emp,
      unionFee: wv.unionFee,
    });

    expect(wizRes.contractMonthlyBase).toBe(wv.expectedContractMonthlyBase);
    expect(wizRes.weightedExtraHours).toBeCloseTo(wv.expectedWeightedExtraHours, 3);
    expect(wizRes.derivedHourlyWage).toBeCloseTo(wv.expectedDerivedHourlyWage, 2);
    expect(wizRes.matchedWithholdingPercent).toBe(wv.expectedMatchedWithholdingPercent);
    expect(wizRes.simulatedNetPayDiff).toBe(0);
  });

  it('round-trips schemaVersion 2 backup JSON (v1.3.0 compatible)', () => {
    const state = {
      ...createInitialAppState(),
      settings: sampleSettings,
      records: [
        {
          id: 'rec-1',
          rawStartEpochMillis: localDateTimeToMillis('2026-12-02', 8, 12),
          recognizedStartEpochMillis: localDateTimeToMillis('2026-12-02', 8, 30),
          endEpochMillis: localDateTimeToMillis('2026-12-02', 19, 30),
          isHoliday: false,
          breakMinutes: 60,
          memo: '테스트 근무',
        },
      ],
      adjustments: [
        {
          id: 'adj-1',
          periodKey: '2026-11-16',
          label: '명절 상여',
          amount: 1_500_000,
          isTaxable: true,
        },
      ],
    };

    const json = serializeStateJson(state, true);
    const parsed = parseStateJson(json, { validateBackup: true });
    expect(parsed).not.toBeNull();
    expect(parsed!.settings.baseSalary).toBe(3_000_000);
    expect(parsed!.records).toHaveLength(1);
    expect(parsed!.adjustments).toHaveLength(1);
  });

  it('rejects incomplete backups without rejecting older records', () => {
    const options = { validateBackup: true };
    const settings = { hourlyWage: 10_000 };
    const record = { startEpochMillis: 1_000, endEpochMillis: 61_000 };

    expect(parseStateJson('{"settings":{}}', options)).toBeNull();
    expect(parseStateJson(JSON.stringify({ settings }), options)).toBeNull();
    expect(parseStateJson(JSON.stringify({ settings, records: [record, {}] }), options)).toBeNull();
    expect(parseStateJson(JSON.stringify({ settings, records: [], adjustments: [{}] }), options)).toBeNull();

    const legacy = parseStateJson(JSON.stringify({ settings, records: [record] }), options);
    expect(legacy?.records[0]?.recognizedStartEpochMillis).toBe(1_000);
  });

  it('computes clock-out primary and expanded options for configured unit and range', () => {
    const fmt = (ms: number) => {
      const d = new Date(ms);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    // 20:19, 15분 단위, 30분 범위 -> 기본 [20:00, 20:15], 확장 [19:00, 19:15, 19:30, 19:45]
    const opt30 = computeClockOutOptions(localDateTimeToMillis('2026-12-02', 20, 19), 15, 30, 4);
    expect(opt30.primarySlots.map(fmt)).toEqual(['20:00', '20:15']);
    expect(opt30.expandedSlots.map(fmt)).toEqual(['19:00', '19:15', '19:30', '19:45']);

    // 20:19, 15분 단위, 60분 범위 -> 기본 4개 [19:30, 19:45, 20:00, 20:15]
    const opt60 = computeClockOutOptions(localDateTimeToMillis('2026-12-02', 20, 19), 15, 60, 2);
    expect(opt60.primarySlots.map(fmt)).toEqual(['19:30', '19:45', '20:00', '20:15']);
    expect(opt60.expandedSlots.map(fmt)).toEqual(['19:00', '19:15']);

    // 자정 직후 00:08, 15분 단위, 30분 범위 -> [전날 23:45, 00:00]
    const midnight = computeClockOutOptions(localDateTimeToMillis('2026-12-02', 0, 8), 15, 30, 2);
    expect(midnight.primarySlots.map(fmt)).toEqual(['23:45', '00:00']);
    expect(new Date(midnight.primarySlots[0]).getDate()).toBe(1);
    expect(new Date(midnight.primarySlots[1]).getDate()).toBe(2);

    // 커스텀 출근 체크 단위 (15분)
    const customSettings: SalarySettings = { ...sampleSettings, clockInUnitMinutes: 15 };
    const snapped15 = new Date(
      snapClockInMillis(localDateTimeToMillis('2026-12-02', 7, 5), false, customSettings),
    );
    expect([snapped15.getHours(), snapped15.getMinutes()]).toEqual([7, 15]);
  });
});

