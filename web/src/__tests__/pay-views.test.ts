import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeView } from '../components/HomeView';
import { HistoryView } from '../components/HistoryView';
import { calibrateFromContractAndPayslip, localDateTimeToMillis } from '../domain/calculator';
import { formatDurationKorean } from '../domain/formatters';
import { createDefaultSalarySettings, createEmptyCalibrationInput, type WorkRecord } from '../domain/models';

afterEach(() => vi.useRealTimers());

describe('pay amounts in Home and History', () => {
  it('explains their different bases without replacing either calculation', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 4, 10));
    const defaults = createDefaultSalarySettings();
    const settings = calibrateFromContractAndPayslip(
      { ...createEmptyCalibrationInput(defaults), annualSalary: 36_000_000 },
      defaults,
    ).derivedSettings;
    const start = localDateTimeToMillis('2026-12-04', 7, 30);
    const records: WorkRecord[] = [{
      id: 'sample',
      rawStartEpochMillis: start,
      recognizedStartEpochMillis: start,
      endEpochMillis: localDateTimeToMillis('2026-12-04', 9, 15),
      isHoliday: false,
      breakMinutes: 0,
      memo: '',
    }];
    const noop = () => undefined;
    const shared = { settings, records, adjustments: [], activeSession: null, showAfterTax: true, onShowAfterTaxChange: noop };
    const home = renderToStaticMarkup(createElement(HomeView, {
      ...shared, clockOutRequest: null, onClockOutRequestHandled: noop,
      onClockIn: noop, onClockInWithPreset: noop, onClockOut: noop,
      onCancelActiveSession: noop, onToggleActiveHoliday: noop,
      onAddAdjustment: noop, onDeleteAdjustment: noop, onOpenWizard: noop,
    }));
    const history = renderToStaticMarkup(createElement(HistoryView, {
      ...shared, onAddRecord: noop, onUpdateRecord: noop, onDeleteRecord: noop,
    }));

    expect(home).toContain('정산 누적 예상 실수령액');
    expect(home).toMatch(/id="btn-home-pay-aftertax"[^>]*aria-pressed="true"/);
    expect(home).toContain('101,444원');
    expect(home).toContain('평일 조출 수당은 실근무가 정규 시간을 넘긴 경우');
    expect(home).toContain('조출은 인정 출근 시각을 지정해요.');
    expect(home.match(/>조출<\/div>/g)).toHaveLength(3);
    expect(home).not.toMatch(/이른\s*출근/);
    expect(history).toContain('실근무 환산액 합계 (세후)');
    expect(history).toMatch(/id="btn-history-pay-aftertax"[^>]*aria-pressed="true"/);
    expect(history).toContain('>실근무<');
    expect(history).toContain('>OT<');
    expect(history).not.toMatch(/기간 실근무|가산 근무|세후 추정/);
    expect(history).toContain('예상 공제액을 뺀 금액');
    expect(home).toContain('기록 탭의 실근무 환산액과는 계산 기준이 달라요.');
    expect(history).toContain('22,191원');
    expect(history).toContain('1시간 45분');
    expect(home).toContain('지난 정산');
    expect(history).toContain('지난 정산');
    expect(home).not.toContain('전달 (마감)');
    expect(history).not.toContain('전달 (마감)');
    const grossHome = renderToStaticMarkup(createElement(HomeView, {
      ...shared, showAfterTax: false, clockOutRequest: null, onClockOutRequestHandled: noop,
      onClockIn: noop, onClockInWithPreset: noop, onClockOut: noop,
      onCancelActiveSession: noop, onToggleActiveHoliday: noop,
      onAddAdjustment: noop, onDeleteAdjustment: noop, onOpenWizard: noop,
    }));
    const grossHistory = renderToStaticMarkup(createElement(HistoryView, {
      ...shared, showAfterTax: false, onAddRecord: noop, onUpdateRecord: noop, onDeleteRecord: noop,
    }));
    expect(grossHome).toContain('정산 누적 예상액 (세전)');
    expect(grossHome).toMatch(/id="btn-home-pay-pretax"[^>]*aria-pressed="true"/);
    expect(grossHome).toContain('예상 세금 · 공제');
    expect(grossHistory).toContain('실근무 환산액 합계 (세전)');
    expect(grossHistory).toContain('세전 환산액');
    expect(grossHistory).toMatch(/id="btn-history-pay-pretax"[^>]*aria-pressed="true"/);
    expect(grossHistory).toContain('세후');

  });

  it('makes fractional work hours readable and rounds minute boundaries', () => {
    expect(formatDurationKorean(0)).toBe('0분');
    expect(formatDurationKorean(0.25)).toBe('15분');
    expect(formatDurationKorean(1.75)).toBe('1시간 45분');
    expect(formatDurationKorean(8)).toBe('8시간');
    expect(formatDurationKorean(1.99999999)).toBe('2시간');
  });
});
