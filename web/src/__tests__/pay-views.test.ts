import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HomeView } from '../components/HomeView';
import { HistoryView } from '../components/HistoryView';
import { localDateTimeToMillis } from '../domain/calculator';
import { formatDurationKorean, formatWon } from '../domain/formatters';
import { createDefaultSalarySettings } from '../domain/models';
import { createPaySnapshot, projectActiveRecord } from '../domain/paySnapshot';

const noop = () => undefined;
const settings = {...createDefaultSalarySettings(), isConfigured: true, hourlyWage: 10_000, baseSalary: 2_000_000, defaultBreakMinutes: 90};
const now = localDateTimeToMillis('2026-12-16', 18, 0);
const begin = localDateTimeToMillis('2026-12-16', 8, 30);
const activeSession = { rawStartEpochMillis: begin, recognizedStartEpochMillis: begin, isHoliday: false };
const records = [projectActiveRecord({
  rawStartEpochMillis: localDateTimeToMillis('2026-12-15', 8, 30),
  recognizedStartEpochMillis: localDateTimeToMillis('2026-12-15', 8, 30), isHoliday: false,
}, localDateTimeToMillis('2026-12-15', 17, 30), settings)];
const pay = createPaySnapshot(records, activeSession, settings, [], now);

describe('pay amounts in Home and History', () => {
  it.each([true, false])('shares the monthly value in both tabs, after tax = %s', showAfterTax => {
    const shared = { settings, pay, showAfterTax, onShowAfterTaxChange: noop };
    const home = renderToStaticMarkup(createElement(HomeView, {
      ...shared, activeSession, clockOutRequest: null, onClockOutRequestHandled: noop,
      onClockIn: noop, onClockInWithPreset: noop, onClockOut: noop,
      onCancelActiveSession: noop, onToggleActiveHoliday: noop, onOpenCurrentHistory: noop, onOpenWizard: noop,
    }));
    const history = renderToStaticMarkup(createElement(HistoryView, {
      ...shared, records, adjustments: [], onAddRecord: noop, onUpdateRecord: noop, onDeleteRecord: noop,
      onAddAdjustment: noop, onDeleteAdjustment: noop, onOpenWizard: noop,
    }));
    const monthly = formatWon(showAfterTax ? pay.currentAccrued.netPay : pay.currentAccrued.gross);
    expect(home).toMatch(new RegExp('id="home-month-pay"[^>]*>' + monthly));
    expect(history).toMatch(new RegExp('id="history-month-pay"[^>]*>' + monthly));
    expect(home).toContain('이전 정산분 포함');
    expect(home).toContain('weekly-overtime-card');
    expect(history).not.toContain('weekly-overtime-card');
    expect(home).not.toContain('지난 정산');
    expect(history).toContain('지난 정산');
    expect(history).toContain('[근무 중 · 실시간]');
    expect(home).not.toContain('계산 기준이 달라요');
    expect(history).not.toContain('계산 기준이 달라요');
  });

  it.each([true, false])('shows completed-day hours, primary pay and separate breakdown rows, after tax = %s', showAfterTax => {
    const completed = projectActiveRecord(activeSession, now, settings);
    const completePay = createPaySnapshot([completed], null, settings, [], now);
    const { daily } = completePay;
    const home = renderToStaticMarkup(createElement(HomeView, {
      settings, pay: completePay, showAfterTax, onShowAfterTaxChange: noop,
      activeSession: null, clockOutRequest: null, onClockOutRequestHandled: noop,
      onClockIn: noop, onClockInWithPreset: noop, onClockOut: noop,
      onCancelActiveSession: noop, onToggleActiveHoliday: noop, onOpenCurrentHistory: noop, onOpenWizard: noop,
    }));
    expect(home).toContain('오늘 예상 급여');
    expect(home).toMatch(new RegExp('id="home-daily-hours"[^>]*>' + formatDurationKorean(daily.totalWorkedHours)));
    expect(home).toMatch(new RegExp('id="home-daily-pay"[^>]*>' + formatWon(showAfterTax ? daily.net : daily.gross)));
    const breakdown = home.match(/id="home-daily-breakdown"[^>]*>((?:(?!<\/dl>).)*)<\/dl>/)?.[1];
    expect(breakdown?.match(/<dd /g)).toHaveLength(2);
    expect(breakdown).toContain(showAfterTax ? '>공제<' : '>수당<');
    const deduction = daily.gross - daily.net;
    expect(breakdown).toContain(showAfterTax
      ? (deduction > 0 ? '-' + formatWon(deduction) : '0원')
      : formatWon(daily.extraPay));
  });

  it('makes fractional work hours readable and rounds minute boundaries', () => {
    expect(formatDurationKorean(0)).toBe('0분');
    expect(formatDurationKorean(0.25)).toBe('15분');
    expect(formatDurationKorean(1.75)).toBe('1시간 45분');
    expect(formatDurationKorean(8)).toBe('8시간');
    expect(formatDurationKorean(1.99999999)).toBe('2시간');
  });
});
