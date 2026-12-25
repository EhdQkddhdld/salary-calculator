import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HomeView } from '../components/HomeView';
import { HistoryView } from '../components/HistoryView';
import { localDateTimeToMillis } from '../domain/calculator';
import { formatDurationKorean, formatWonPlain } from '../domain/formatters';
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
      ...shared, activeSession, hasClockedOutToday: false, clockOutRequest: null, onClockOutRequestHandled: noop,
      onClockIn: noop, onClockInWithPreset: noop, onClockOut: () => true, onGeofenceClockOut: () => 'stale' as const,
      onCancelActiveSession: noop, onToggleActiveHoliday: noop, onOpenCurrentHistory: noop, onOpenWizard: noop,
    }));
    const history = renderToStaticMarkup(createElement(HistoryView, {
      ...shared, records, adjustments: [], onAddRecord: noop, onUpdateRecord: noop, onDeleteRecord: noop,
      onAddAdjustment: noop, onDeleteAdjustment: noop, onOpenWizard: noop,
    }));
    const monthly = formatWonPlain(showAfterTax ? pay.currentAccrued.netPay : pay.currentAccrued.gross);
    // Design v2.5: the 정산 누적 shortcut left 홈 (spec 5-6); 기록 keeps the shared monthly value.
    expect(home).not.toContain('id="home-month-pay"');
    expect(history).toMatch(new RegExp('id="history-month-pay"[^>]*>' + monthly + '<span class="ds-u">원'));
    expect(home).toContain('이전 정산분 포함');
    expect(home).toContain('weekly-overtime-card');
    expect(history).not.toContain('weekly-overtime-card');
    expect(home).not.toContain('지난 정산');
    expect(history).toContain('지난 정산');
    expect(history).toContain('id="history-live-shift"');
    expect(history).toContain('근무 중');
    expect(home).not.toContain('계산 기준이 달라요');
    expect(history).not.toContain('계산 기준이 달라요');
  });

  it.each([true, false])('keeps the idle home compact, already clocked out today = %s', hasClockedOutToday => {
    const completed = projectActiveRecord(activeSession, now, settings);
    const completePay = createPaySnapshot(hasClockedOutToday ? [completed] : [], null, settings, [], now);
    const home = renderToStaticMarkup(createElement(HomeView, {
      settings, pay: completePay, showAfterTax: true, onShowAfterTaxChange: noop,
      activeSession: null, hasClockedOutToday, clockOutRequest: null, onClockOutRequestHandled: noop,
      onClockIn: noop, onClockInWithPreset: noop, onClockOut: () => true, onGeofenceClockOut: () => 'stale' as const,
      onCancelActiveSession: noop, onToggleActiveHoliday: noop, onOpenCurrentHistory: noop, onOpenWizard: noop,
    }));
    expect(home).toContain(hasClockedOutToday ? '>퇴근<' : '>오늘 출근 전<');
    expect(home).not.toContain('id="home-live-pay"');
    expect(home).not.toContain('오늘 예상 급여');
    expect(home).toContain('이번 주 누적');
    expect(home).toMatch(new RegExp('id="home-week-pay"[^>]*>' + formatWonPlain(completePay.week.netPay) + '<span class="ds-u">원'));
    expect(home).not.toContain('id="home-month-pay"');
    expect(home).toContain(hasClockedOutToday ? 'id="home-today-pay"' : '출근 시각 빠른 지정');
    expect(home).toContain('weekly-overtime-card');
  });

  it('makes fractional work hours readable and rounds minute boundaries', () => {
    expect(formatDurationKorean(0)).toBe('0분');
    expect(formatDurationKorean(0.25)).toBe('15분');
    expect(formatDurationKorean(1.75)).toBe('1시간 45분');
    expect(formatDurationKorean(8)).toBe('8시간');
    expect(formatDurationKorean(1.99999999)).toBe('2시간');
  });
});
