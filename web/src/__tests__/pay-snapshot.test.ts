import { describe, expect, it } from 'vitest';
import { getBillingPeriod, localDateTimeToMillis } from '../domain/calculator';
import { createDefaultSalarySettings, type PeriodAdjustment } from '../domain/models';
import { createPaySnapshot, projectActiveRecord, valueRecord } from '../domain/paySnapshot';
import { parseStateJson } from '../storage/stateStore';

const settings = {...createDefaultSalarySettings(), isConfigured: true, hourlyWage: 10_000, baseSalary: 2_000_000,
  defaultBreakMinutes: 90, useAutoInsurance: false, useSimplifiedTaxTable: false, employmentInsuranceRate: 0.15};
const t = (date: string, hour: number, minute = 0) => localDateTimeToMillis(date, hour, minute);
const session = (date: string, hour = 8, minute = 30, isHoliday = false) => ({
  rawStartEpochMillis: t(date, hour, minute), recognizedStartEpochMillis: t(date, hour, minute), isHoliday,
});
const line = (date: string, endHour = 17, endMinute = 30) => ({
  ...projectActiveRecord(session(date), t(date, endHour, endMinute), settings), id: date,
});

describe('one pay projection for tiered views', () => {
  it('matches the spec wage example and second-by-second updates', () => {
    const active = session('2026-12-08');
    const now = t('2026-12-08', 18);
    const days = [16,17,18,19,20,23,24,25,26,27].map(day => day === 16 ? '2026-12-07' : `2026-11-${day}`);
    const records = days.map(day => line(day));
    const pay = createPaySnapshot(records, active, settings, [], now);
    expect(pay.todayLiveSnapshot).toMatchObject({totalLiveWon: 82500, net: 70125, workDate: '2026-12-08'});
    expect(pay.week).toMatchObject({gross: 157500, netPay: 133875});
    expect(pay.currentAccrued).toMatchObject({gross: 832500, netPay: 707625});
    const tick = createPaySnapshot(records, active, settings, [], now + 1000);
    const delta = tick.todayLiveSnapshot!.totalLiveWon - 82500;
    expect(delta).toBeGreaterThan(0);
    expect(tick.week.gross - pay.week.gross).toBe(delta);
    expect(tick.currentAccrued.gross - pay.currentAccrued.gross).toBe(delta);
  });

  it.each([
    ['2026-12-17', 8, 30, '2026-12-17', 17, 15, false],
    ['2026-12-15', 22, 0, '2026-12-16', 2, 15, false],
    ['2026-12-13', 22, 0, '2026-12-14', 2, 15, true],
  ] as const)('matches the accepted end exactly for %s including boundary cases', (day, h, m, endDay, eh, em, holiday) => {
    const active = session(day, h, m, holiday);
    const end = t(endDay, eh, em);
    const before = createPaySnapshot([line('2026-12-08')], active, settings, [], end + 40_123);
    const preview = before.previewClockOut(end);
    const saved = {...projectActiveRecord(active, end, settings), id: 'saved'};
    const after = createPaySnapshot([line('2026-12-08'), saved], null, settings, [], end + 40_123);
    expect(preview.week).toMatchObject({gross: after.week.gross, netPay: after.week.netPay});
    expect(preview.month).toMatchObject({gross: after.currentAccrued.gross, netPay: after.currentAccrued.netPay});
    expect(preview.shift!.totalLiveWon).toBe(valueRecord(saved, settings).gross);
    expect(preview.shift!.net).toBe(after.shiftNet(valueRecord(saved, settings)));
    expect(preview.shift?.shift?.totalWorkedHours).toBeGreaterThan(0);
    expect(before.todayLiveSnapshot?.workDate).toBe(day);
    if (day === '2026-12-15') {
      expect(before.currentAccrued.gross).toBe(0);
      expect(before.periodAccrued(getBillingPeriod(day, 16)).count).toBe(2);
    }
    if (day === '2026-12-13') expect(before.week.gross).toBe(0);
  });

  it('shows a boundary week without mixing its previous-period records into this period', () => {
    const now = t('2026-12-17', 17, 30);
    const records = [14,15,16].map(day => line(`2026-12-${day}`));
    const pay = createPaySnapshot(records, session('2026-12-17'), settings, [], now);
    expect(pay.week).toMatchObject({gross: 300000, crossesPeriod: true});
    expect(createPaySnapshot(records.slice(0, 2), null, settings, [], t('2026-12-15',18)).week.crossesPeriod).toBe(true);
    expect(pay.currentAccrued).toMatchObject({gross: 150000, count: 2});
    expect(pay.periodAccrued(getBillingPeriod('2026-12-15',16))).toMatchObject({gross: 150000, count: 2});
    expect(pay.periodAccrued(getBillingPeriod('2027-01-20',16))).toMatchObject({gross: 0, count: 0});
  });

  it('updates the selected period with additions/deductions and leaves the week alone', () => {
    const now = t('2026-12-17', 17, 30);
    const adjustment = (amount: number): PeriodAdjustment => ({id: String(amount), periodKey:'2026-12-16', label:'fixture', amount, isTaxable:false});
    const source = [line('2026-12-16')];
    const pay = (adjustments: PeriodAdjustment[]) => createPaySnapshot(source, null, settings, adjustments, now);
    const old = pay([]);
    const next = pay([adjustment(10_000),adjustment(-5_000)]);
    expect(old.currentAccrued).toMatchObject({gross: 75_000, netPay: 63_750});
    expect(next.currentAccrued).toMatchObject({gross: 85_000, netPay: 68_750, extraDeduction: 5000});
    expect(next.week).toEqual(old.week);
    expect(pay([]).currentAccrued).toEqual(old.currentAccrued);
  });

  it('reads and values v1 records without altering their source or requiring a persisted pay value', () => {
    const day = '2026-12-16';
    const input = {schemaVersion: 1, settings, records: [{
      id:'legacy', startEpochMillis:t(day,8,30), endEpochMillis:t(day,17,30), breakMinutes:90, memo:'keep',
    }]};
    const before = JSON.stringify(input);
    const state = parseStateJson(before)!;
    expect(state.records[0].memo).toBe('keep');
    expect(state.records[0].scheduledBreakMinutes).toBeUndefined();
    expect(createPaySnapshot(state.records, null, state.settings, [], t(day,18)).currentAccrued.gross).toBe(75000);
    expect(JSON.stringify(input)).toBe(before);
  });
});
