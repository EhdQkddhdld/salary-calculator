import { describe, expect, it } from 'vitest';
import { createInitialAppState, parseStateJson, serializeStateJson } from '../storage/stateStore';

const options = { validateBackup: true };
const legacy = {
  settings: { hourlyWage: 10_000 },
  records: [{ id: 'legacy', startEpochMillis: 1_000, endEpochMillis: 61_000 }],
};

describe('backup version and shift chronology', () => {
  it.each([undefined, 1, 2])('accepts supported backup version %s', (schemaVersion) => {
    const result = parseStateJson(JSON.stringify({ ...legacy, schemaVersion }), options);
    expect(result?.schemaVersion).toBe(2);
    expect(result?.records[0]?.recognizedStartEpochMillis).toBe(1_000);
  });

  it.each([0, 3, 999, null, '2', {}, true])('rejects unsupported version %s', (schemaVersion) => {
    expect(parseStateJson(JSON.stringify({ ...legacy, schemaVersion }), options)).toBeNull();
  });

  it.each([999, 1_000, true, ' ', null, -3, 1.1, 8_640_000_000_000_001])(
    'rejects a restore with invalid or non-forward end time %s',
    (endEpochMillis) => {
      expect(parseStateJson(JSON.stringify({
        ...legacy,
        records: [legacy.records[0], { ...legacy.records[0], endEpochMillis }],
      }), options)).toBeNull();
    },
  );

  it('rejects malformed recognized and raw starts instead of silently substituting them', () => {
    for (const fields of [{ recognizedStartEpochMillis: false }, { rawStartEpochMillis: null }]) {
      expect(parseStateJson(JSON.stringify({
        ...legacy,
        records: [{ ...legacy.records[0], ...fields }],
      }), options)).toBeNull();
    }
    expect(parseStateJson(JSON.stringify({
      ...legacy,
      activeSession: { recognizedStartEpochMillis: 1_000, rawStartEpochMillis: false },
    }), options)).toBeNull();
  });

  it('round-trips a valid record, an active session, and an adjustment', () => {
    const state = {
      ...createInitialAppState(),
      settings: { ...createInitialAppState().settings, isConfigured: true, hourlyWage: 10_000 },
      records: [{
        id: 'edited', rawStartEpochMillis: 70_000, recognizedStartEpochMillis: 1_000,
        endEpochMillis: 61_000, isHoliday: false, breakMinutes: 0, memo: '과거 근무로 수정',
      }],
      activeSession: { rawStartEpochMillis: 80_000, recognizedStartEpochMillis: 90_000, isHoliday: false },
      adjustments: [{ id: 'a', periodKey: '2026-12-16', label: '상여', amount: 1000, isTaxable: true }],
    };
    expect(parseStateJson(serializeStateJson(state), options)).toEqual(state);
  });
});
