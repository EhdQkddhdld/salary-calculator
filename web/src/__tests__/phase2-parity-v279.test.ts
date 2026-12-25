import { describe, expect, it } from 'vitest';
import {
  calculateLiveEarnings,
  calculatePeriodSummary,
  calculateRecordShift,
  calculateShift,
  getBillingPeriod,
  localDateTimeToMillis,
  snapClockInMillis,
} from '../domain/calculator';
import { createDefaultSalarySettings, type WorkRecord } from '../domain/models';
import { createPaySnapshot } from '../domain/paySnapshot';

describe('Phase 2 v2.7.9 parity & edge-case guards', () => {
  const baseSettings = {
    ...createDefaultSalarySettings(),
    isConfigured: true,
    hourlyWage: 10_000,
    baseSalary: 2_000_000,
    useBreakWindow: true,
    lunchStartHour: 12,
    lunchStartMinute: 0,
    lunchEndHour: 13,
    lunchEndMinute: 0,
    morningBreakMinutes: 15,
    afternoonBreakMinutes: 15,
    defaultBreakMinutes: 90,
  };

  it('C4: avoids 15-minute backward jump at 4h and 8h raw elapsed minutes', () => {
    const s = { ...baseSettings, lunchStartHour: 18, lunchStartMinute: 0, lunchEndHour: 19, lunchEndMinute: 0 };
    const start = localDateTimeToMillis('2026-12-08', 8, 0);
    const at239 = calculateShift(start, start + 239 * 60_000, false, 90, s, 90);
    const at240 = calculateShift(start, start + 240 * 60_000, false, 90, s, 90);
    const at245 = calculateShift(start, start + 245 * 60_000, false, 90, s, 90);
    const at479 = calculateShift(start, start + 479 * 60_000, false, 90, s, 90);
    const at480 = calculateShift(start, start + 480 * 60_000, false, 90, s, 90);
    const at485 = calculateShift(start, start + 485 * 60_000, false, 90, s, 90);

    expect(at240.totalWorkedHours).toBeGreaterThanOrEqual(at239.totalWorkedHours);
    expect(at245.totalWorkedHours).toBeGreaterThanOrEqual(at240.totalWorkedHours);
    expect(at480.totalWorkedHours).toBeGreaterThanOrEqual(at479.totalWorkedHours);
    expect(at485.totalWorkedHours).toBeGreaterThanOrEqual(at480.totalWorkedHours);
    expect(at245.totalWorkedHours).toBeCloseTo(at240.totalWorkedHours, 4);
  });

  it('C5: does not treat lunchStart == lunchEnd as a 24-hour break', () => {
    const settings = {
      ...baseSettings,
      lunchStartHour: 12,
      lunchStartMinute: 0,
      lunchEndHour: 12,
      lunchEndMinute: 0,
      morningBreakMinutes: 0,
      afternoonBreakMinutes: 0,
      defaultBreakMinutes: 0,
    };
    const start = localDateTimeToMillis('2026-12-08', 9, 0);
    const end = localDateTimeToMillis('2026-12-08', 18, 0);
    const shift = calculateShift(start, end, false, 0, settings, 0);
    expect(shift.totalWorkedHours).toBeCloseTo(9, 4);
  });

  it('C6: respects manually edited breakMinutes even when useBreakWindow is true', () => {
    const record: WorkRecord = {
      id: 'edited-break',
      rawStartEpochMillis: localDateTimeToMillis('2026-12-08', 8, 30),
      recognizedStartEpochMillis: localDateTimeToMillis('2026-12-08', 8, 30),
      endEpochMillis: localDateTimeToMillis('2026-12-08', 17, 30),
      isHoliday: false,
      breakMinutes: 30,
      scheduledBreakMinutes: 90,
      memo: '',
    };
    const shift = calculateRecordShift(record, baseSettings);
    expect(shift.totalWorkedHours).toBeCloseTo(8.5, 4);
  });

  it('H8: detects midnight-spanning lunch break on dayOffset = -1', () => {
    const settings = {
      ...baseSettings,
      lunchStartHour: 23,
      lunchStartMinute: 30,
      lunchEndHour: 0,
      lunchEndMinute: 30,
      morningBreakMinutes: 0,
      afternoonBreakMinutes: 0,
      defaultBreakMinutes: 60,
    };
    const start = localDateTimeToMillis('2026-12-09', 0, 0);
    const end = localDateTimeToMillis('2026-12-09', 2, 0);
    const shift = calculateShift(start, end, false, 60, settings, 60);
    // Overlaps 00:00~00:30 from 2026-12-08 23:30~00:30 window => 30m break => 1.5h worked
    expect(shift.totalWorkedHours).toBeCloseTo(1.5, 4);
  });

  it('C8: includes actual worked shift and OT on half-day leave records', () => {
    const record: WorkRecord = {
      id: 'half-am',
      rawStartEpochMillis: localDateTimeToMillis('2026-12-08', 13, 0),
      recognizedStartEpochMillis: localDateTimeToMillis('2026-12-08', 13, 0),
      endEpochMillis: localDateTimeToMillis('2026-12-08', 18, 30),
      isHoliday: false,
      leaveType: 'half_am',
      breakMinutes: 0,
      scheduledBreakMinutes: 0,
      memo: '',
    };
    const settings = { ...baseSettings, useBreakWindow: false, regularHoursPerDay: 8, defaultBreakMinutes: 60 };
    const shift = calculateRecordShift(record, settings);
    expect(shift.totalWorkedHours).toBeCloseTo(9.5, 4);
    expect(shift.regularHours).toBeCloseTo(8, 4);
    expect(shift.weekdayOvertimeHours).toBeCloseTo(1.5, 4);
    expect(shift.overtimePay).toBeGreaterThan(0);
  });

  it('C9: computes tax/insurance for hourly-only settings and clamps manual over-deduction', () => {
    const settings = {
      ...createDefaultSalarySettings(),
      isConfigured: true,
      baseSalary: 0,
      hourlyWage: 15_000,
      useAutoInsurance: false,
      useSimplifiedTaxTable: false,
      manualHealthInsurance: 5_000_000,
      manualNationalPension: 5_000_000,
      employmentInsuranceRate: 0.009,
    };
    const record: WorkRecord = {
      id: 'r1',
      rawStartEpochMillis: localDateTimeToMillis('2026-12-08', 9, 0),
      recognizedStartEpochMillis: localDateTimeToMillis('2026-12-08', 9, 0),
      endEpochMillis: localDateTimeToMillis('2026-12-08', 18, 0),
      isHoliday: false,
      breakMinutes: 60,
      scheduledBreakMinutes: 60,
      memo: '',
    };
    const period = getBillingPeriod('2026-12-08', settings.periodStartDay);
    const summary = calculatePeriodSummary([record], period, settings);
    expect(summary.grossPay).toBe(120_000);
    expect(summary.netPay).toBeGreaterThanOrEqual(0);
    expect(summary.totalDeduction).toBeLessThanOrEqual(summary.grossPay);
  });

  it('H6: early-window live perSecRate uses 1.0x rate before exceeding regular hours', () => {
    const settings = {
      ...baseSettings,
      useBreakWindow: false,
      regularStartHour: 8,
      regularStartMinute: 0,
      earlyDeadlineHour: 7,
      earlyDeadlineMinute: 30,
      overtimeMultiplier: 1.5,
      hourlyWage: 36_000,
    };
    const start = localDateTimeToMillis('2026-12-08', 7, 0);
    const now = localDateTimeToMillis('2026-12-08', 7, 10);
    const live = calculateLiveEarnings(start, now, false, settings);
    expect(live.perSecRate).toBeCloseTo(10, 3);
  });

  it('H7: clamps earlyDeadline below regularStart during clock-in snap', () => {
    const settings = {
      ...baseSettings,
      regularStartHour: 9,
      regularStartMinute: 0,
      earlyDeadlineHour: 9,
      earlyDeadlineMinute: 30,
    };
    const raw = localDateTimeToMillis('2026-12-08', 9, 0);
    const snapped = snapClockInMillis(raw, false, settings);
    expect(snapped).toBe(localDateTimeToMillis('2026-12-08', 9, 0));
  });

  it('H8: excludes non-taxable bonus from tax/insurance scaling ratio in paySnapshot', () => {
    const settings = {
      ...createDefaultSalarySettings(),
      isConfigured: true,
      hourlyWage: 10_000,
      baseSalary: 2_000_000,
      defaultBreakMinutes: 60,
      useBreakWindow: false,
      useAutoInsurance: false,
      useSimplifiedTaxTable: false,
      employmentInsuranceRate: 0.1,
    };
    const record: WorkRecord = {
      id: 'w1',
      rawStartEpochMillis: localDateTimeToMillis('2026-12-08', 9, 0),
      recognizedStartEpochMillis: localDateTimeToMillis('2026-12-08', 9, 0),
      endEpochMillis: localDateTimeToMillis('2026-12-08', 18, 0),
      isHoliday: false,
      breakMinutes: 60,
      scheduledBreakMinutes: 60,
      memo: '',
    };
    const period = getBillingPeriod('2026-12-08', settings.periodStartDay);
    const withoutBonus = createPaySnapshot([record], null, settings, [], localDateTimeToMillis('2026-12-08', 19, 0));
    const withNonTaxBonus = createPaySnapshot(
      [record],
      null,
      settings,
      [{ id: 'b1', periodKey: period.key, label: '식대', amount: 100_000, isTaxable: false }],
      localDateTimeToMillis('2026-12-08', 19, 0),
    );
    expect(withNonTaxBonus.currentAccrued.gross - withoutBonus.currentAccrued.gross).toBe(100_000);
    expect(withNonTaxBonus.currentAccrued.netPay - withoutBonus.currentAccrued.netPay).toBe(100_000);
  });
});
