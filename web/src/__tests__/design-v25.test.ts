import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TodaySlipCard, buildTodaySlip, todaySlipText } from '../components/TodaySlipCard';
import { localDateTimeToMillis } from '../domain/calculator';
import { createDefaultSalarySettings } from '../domain/models';
import { createPaySnapshot, projectActiveRecord } from '../domain/paySnapshot';

const settings = { ...createDefaultSalarySettings(), isConfigured: true, hourlyWage: 17_241, baseSalary: 2_600_000, preservationAllowance: 400_000 };
const start = localDateTimeToMillis('2026-12-08', 8, 30);
const end = localDateTimeToMillis('2026-12-08', 17, 45);
const record = { ...projectActiveRecord({ rawStartEpochMillis: start, recognizedStartEpochMillis: start, isHoliday: false }, end, settings), id: 'today' };
const pay = createPaySnapshot([record], null, settings, [], localDateTimeToMillis('2026-12-08', 18, 0));

describe('오늘 명세서 (design v2.5)', () => {
  it('adds up: 세전 합계 − 공제 = 세후 합계, and matches the existing daily net', () => {
    const { slip } = pay.daily;
    expect(slip.gross).toBe(pay.daily.gross);
    expect(slip.net).toBe(pay.daily.net);
    expect(slip.gross - slip.tax - slip.insurance - slip.other).toBe(slip.net);
    expect(slip.base + slip.overtime + slip.nightHoliday).toBeCloseTo(slip.gross, -1);
  });

  it('shares plain text with every line of the card', () => {
    const text = todaySlipText(pay);
    const { lines } = buildTodaySlip(pay);
    expect(text.split('\n')[0]).toBe('오늘 명세서 · 2026년 12월 8일 (화)');
    expect(text).toContain('출근 08:30 → 퇴근 17:45');
    for (const line of lines) expect(text).toContain(line.value);
    expect(text).toContain('(예상)');
    expect(text.split('\n').at(-1)).toMatch(/^오늘 세후 합계 [\d,]+원$/);
  });

  it('renders the card with a quiet share action and no red', () => {
    const html = renderToStaticMarkup(createElement(TodaySlipCard, { pay, onShare: () => undefined }));
    expect(html).toContain('오늘 명세서');
    expect(html).toContain('id="btn-share-slip"');
    expect(html).not.toMatch(/rose|red|--stop/);
  });
});
