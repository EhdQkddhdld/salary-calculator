import { describe, expect, it } from 'vitest';
import { calculateLiveEarnings } from '../domain/calculator';
import { createDefaultSalarySettings } from '../domain/models';

describe('휴게 차감 실근무 타이머', () => {
  it.each([[239,59,'03:59:59'],[240,0,'04:00:00'],[255,0,'04:00:00'],[270,1,'04:00:01'],[480,0,'07:30:00'],[510,0,'07:30:00'],[540,1,'07:30:01']])('%i분 %i초 → %s', (elapsedMinutes, seconds, expected) => {
    const start = Date.UTC(2026, 11, 8, 0);
    const settings = {...createDefaultSalarySettings(), defaultBreakMinutes:90};
    expect(calculateLiveEarnings(start, start + elapsedMinutes * 60_000 + seconds * 1_000, false, settings).timerText).toBe(expected);
  });
});
