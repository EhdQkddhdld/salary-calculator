import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HomeView, splitGaugeDeduction } from '../components/HomeView';
import { localDateTimeToMillis } from '../domain/calculator';
import { formatWon } from '../domain/formatters';
import { createDefaultSalarySettings } from '../domain/models';
import { createPaySnapshot } from '../domain/paySnapshot';

const noop = () => undefined;
const settings = { ...createDefaultSalarySettings(), isConfigured: true, hourlyWage: 13_600, baseSalary: 2_600_000 };
const begin = localDateTimeToMillis('2026-12-08', 7, 30);
const activeSession = { rawStartEpochMillis: begin, recognizedStartEpochMillis: begin, isHoliday: false };
const pay = createPaySnapshot([], activeSession, settings, [], localDateTimeToMillis('2026-12-08', 13, 49));

function renderHome(showAfterTax: boolean) {
  return renderToStaticMarkup(createElement(HomeView, {
    settings, pay, showAfterTax, onShowAfterTaxChange: noop, activeSession, hasClockedOutToday: false,
    clockOutRequest: null, onClockOutRequestHandled: noop, onClockIn: noop, onClockInWithPreset: noop,
    onClockOut: () => true, onGeofenceClockOut: () => 'stale' as const, onCancelActiveSession: noop,
    onToggleActiveHoliday: noop, onOpenWizard: noop,
  }));
}

describe('홈 게이지 세후 공제 표시', () => {
  const live = pay.todayLiveSnapshot!;
  const fillPct = Math.round(live.progressFraction * 100);

  it('splits the filled length by the deduction share (red width = fill × deduction / gross)', () => {
    const g = splitGaugeDeduction(100_000, 88_000, 80, true);
    expect(g.deductionWon).toBe(12_000);
    expect(g.deductionFillPct).toBeCloseTo(9.6, 6);
    expect(g.netFillPct).toBeCloseTo(70.4, 6);
    expect(g.netFillPct + g.deductionFillPct).toBeCloseTo(80, 6);
  });

  it('keeps the whole fill emerald in 세전 mode and handles zero gross', () => {
    expect(splitGaugeDeduction(100_000, 88_000, 80, false)).toMatchObject({ show: false, deductionFillPct: 0, netFillPct: 80 });
    expect(splitGaugeDeduction(0, 0, 0, true)).toMatchObject({ show: false, deductionWon: 0 });
  });

  it('세후: red tail segment and "공제 −N원" caption using the live 세전 − 세후', () => {
    const html = renderHome(true);
    const deduction = live.totalLiveWon - live.net;
    expect(deduction).toBeGreaterThan(0);
    expect(html).toContain('class="ds-bar-ded"');
    expect(html).toContain(`정규 `);
    expect(html).toMatch(new RegExp(`· ${fillPct}%</span>`));
    expect(html).toContain(`id="home-gauge-deduction"`);
    expect(html).toContain(`공제 −${formatWon(deduction)}`);
  });

  it('세전: unchanged all-emerald fill and captions', () => {
    const html = renderHome(false);
    expect(html).not.toContain('ds-bar-ded');
    expect(html).not.toContain('home-gauge-deduction');
    expect(html).toContain(`<i style="width:${fillPct}%"></i>`);
    expect(html).toContain(`<span>${fillPct}%</span>`);
  });
});
