import { describe, expect, it } from 'vitest';
import { calculateRecordShift, computeClockOutOptions, snapClockInMillis, snapClockOutMillis } from '../domain/calculator';
import { createDefaultSalarySettings } from '../domain/models';
import { createPaySnapshot, projectActiveRecord } from '../domain/paySnapshot';
import { parseStateJson, serializeStateJson } from '../storage/stateStore';

const at = (h: number, m: number, s = 0) => new Date(2026, 11, 7, h, m, s).getTime();
const settings = {
  ...createDefaultSalarySettings(),
  clockInUnitMinutes: 15, clockOutUnitMinutes: 15, enableClockInSnap: true,
  hourlyWage: 28_400, taxCalibrationFactor: 1.047,
};

describe('v2.3.0 recognized attendance endpoints', () => {
  it('keeps existing clock-in ceiling and stores an earlier floored clock-out as zero hours/pay', () => {
    const start = at(8, 17);
    const active = { rawStartEpochMillis: start, recognizedStartEpochMillis: snapClockInMillis(start, false, settings), isHoliday: false };
    const target = at(8, 19, 59);
    const end = snapClockOutMillis(target, 15);
    expect(active.recognizedStartEpochMillis).toBe(at(8, 30));
    expect(end).toBe(at(8, 15));
    const record = projectActiveRecord(active, end, settings);
    const saved = { schemaVersion: 2 as const, updatedAtMillis: target, settings, records: [record], adjustments: [], activeSession: null };
    const restored = parseStateJson(serializeStateJson(saved, true), { validateBackup: true });
    expect(restored?.records).toEqual([record]);
    expect(restored?.settings.taxCalibrationFactor).toBe(1.047);
    expect(calculateRecordShift(record, settings).totalWorkedHours).toBe(0);
    expect(createPaySnapshot([record], null, settings, [], target).daily.net).toBe(0);
  });

  it('uses the same end for the candidate list, 30-minute units and already snapped times', () => {
    const target = at(20, 19, 59);
    expect(snapClockOutMillis(target, 30)).toBe(at(20, 0));
    expect(computeClockOutOptions(target, 15).nearSlotMillis).toBe(at(20, 15));
    expect(snapClockOutMillis(at(20, 15), 15)).toBe(at(20, 15));
    expect(snapClockOutMillis(at(0, 1), 15)).toBe(at(0, 0));
  });

  it('uses the same confirmed endpoint for preview and saved cumulative pay', () => {
    const start = at(8, 30);
    const active = {rawStartEpochMillis: start, recognizedStartEpochMillis: start, isHoliday: false};
    const now = at(17, 41, 10);
    const end = snapClockOutMillis(now, 15);
    const preview = createPaySnapshot([], active, settings, [], now).previewClockOut(end);
    const saved = createPaySnapshot([projectActiveRecord(active, end, settings)], null, settings, [], now);
    expect(preview.month.netPay).toBe(saved.currentAccrued.netPay);
    expect(preview.week.netPay).toBe(saved.week.netPay);
    expect(preview.shift?.net).toBe(saved.daily.net);
  });
});
