import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { comparePayslipTotals, createAnnualForecast, WizardView } from '../components/WizardView';
import { formatWon } from '../domain/formatters';
import { createDefaultSalarySettings, createEmptyCalibrationInput } from '../domain/models';
import { createInitialAppState, serializeStateJson } from '../storage/stateStore';

const settings = createDefaultSalarySettings();
const annualOnly = {
  ...createEmptyCalibrationInput(settings),
  annualSalary: 36_000_000,
  annualDivisor: 12,
};

describe('wizard figures and payslip evidence', () => {
  it('requires the two recorded totals and distinguishes confirmed zero from missing deductions', () => {
    expect(comparePayslipTotals(0, 0)).toEqual({ status: 'incomplete' });
    expect(comparePayslipTotals(3_000_000, 0)).toEqual({ status: 'incomplete' });
    expect(comparePayslipTotals(3_000_000, 0, true)).toEqual({ status: 'valid', net: 3_000_000 });
    expect(comparePayslipTotals(3_000_000, 350_000)).toEqual({ status: 'valid', net: 2_650_000 });
    expect(comparePayslipTotals(3_000_000, 3_000_000)).toEqual({ status: 'valid', net: 0 });
    expect(comparePayslipTotals(3_000_000, 3_000_001)).toEqual({ status: 'invalid' });
  });

  it('never uses payslip totals, deductions or hours for the annual forecast', () => {
    const slip = { ...annualOnly, grossPay: 4_000_000, totalDeduction: 900_000,
      overtimePay: 1_000_000, overtimeHours: 50, incomeTax: 700_000 };
    const forecast = createAnnualForecast(slip, settings);
    expect(forecast).toEqual(createAnnualForecast(annualOnly, settings));
    expect(forecast.monthlyGross).toBe(3_000_000);
    expect(forecast.settings.hourlyWage).toBe(14_354.07);
  });

  it('shows the selected split and uses the same gross/net preview figures as the annual-only report', () => {
    const configured = { ...settings, annualSalary: 39_000_000, annualDivisor: 13 };
    const expected = createAnnualForecast({
      ...annualOnly, annualSalary: configured.annualSalary, annualDivisor: 13,
    }, configured);
    const render = (showAfterTax: boolean) => renderToStaticMarkup(createElement(WizardView, {
      currentSettings: configured, showAfterTax, onShowAfterTaxChange: () => {},
      displayedMonthlyPay: 0, displayedHourlyWage: '0원', onApplySettings: () => {},
    }));
    const before = render(false), after = render(true);
    for (const divisor of [12, 13, 14, 16]) expect(before).toContain(`>${divisor}분할<`);
    expect(before).toContain('13분할 기준 · 월 세전');
    expect(before).toContain(formatWon(expected.monthlyGross));
    expect(after).toContain('13분할 기준 · 월 예상 실수령');
    expect(after).toContain(formatWon(expected.monthlyNet));
    expect(expected.monthlyNet).toBeLessThan(expected.monthlyGross);
  });

  it('saves updated annual pay while preserving a configured hourly wage and deductions', () => {
    const configured = { ...settings, isConfigured: true, hourlyWage: 17_411,
      taxCalibrationFactor: 1.14, healthInsuranceBase: 120_000, useAutoInsurance: false,
      preservationAllowance: 500_000, defaultBreakMinutes: 90 };
    const report = createAnnualForecast({ annualSalary: 39_000_000, annualDivisor: 13 }, configured);
    expect(report.usesExistingHourlyWage).toBe(true);
    expect(report.settings).toEqual({
      ...configured, annualSalary: 39_000_000, annualDivisor: 13, baseSalary: 2_500_000,
    });
    expect(report.monthlyGross).toBe(3_000_000);
  });

  it('puts the quick forecast button before the collapsed optional detail', () => {
    const html = renderToStaticMarkup(
      createElement(WizardView, {
        currentSettings: settings,
        showAfterTax: false,
        onShowAfterTaxChange: () => {},
        displayedMonthlyPay: 0,
        displayedHourlyWage: '0원',
        onApplySettings: () => {},
      }),
    );
    expect(html.indexOf('예상액 보기')).toBeGreaterThan(0);
    expect(html.indexOf('예상액 보기')).toBeLessThan(html.indexOf('<details'));
    expect(html).toMatch(/<details class=/);
    expect(html).not.toMatch(/<details[^>]+\sopen(?:\s|=|>)/);
    expect(html).toContain('명세서로 정밀 검산');
    const detail = html.split('<details')[1].split('</details>')[0];
    expect(detail.match(/<input type="text"/g)).toHaveLength(2);
    expect(detail).toContain('지급총액 (원)');
    expect(detail).toContain('공제총액 (원)');
    expect(detail).not.toContain('역산');
    expect(detail).not.toContain('급여 프로필로 저장하기');
  });
});

describe('tax display preference', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the saved after-tax choice on a new app mount', () => {
    const state = createInitialAppState();
    state.settings = { ...state.settings, isConfigured: true, baseSalary: 3_000_000, hourlyWage: 14_354 };
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => ({
          salary_calculator_hybrid_state_v2: serializeStateJson(state),
          'salarycalc.wizardShowAfterTax': 'true',
        })[key] ?? null,
      },
    });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('세후 시급');
    expect(html).not.toContain('세전 시급');
  });

  it('shares the Android preference across different WebView origins', () => {
    const state = createInitialAppState();
    state.settings = { ...state.settings, isConfigured: true, baseSalary: 3_000_000, hourlyWage: 14_354 };
    vi.stubGlobal('window', {
      localStorage: { getItem: () => 'true' },
      SalaryNativeBridge: {
        getState: () => serializeStateJson(state),
        getPayDisplayAfterTax: () => 'false',
      },
    });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('세전 시급');
    expect(html).not.toContain('세후 시급');
  });

});
