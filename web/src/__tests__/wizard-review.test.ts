import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { comparePayslipTotals, createAnnualForecast, verifyPayslipAgainstAnnual, WizardView } from '../components/WizardView';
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

  it('updates hourly wage along with annual pay while preserving deductions', () => {
    const configured = { ...settings, isConfigured: true, hourlyWage: 17_411,
      taxCalibrationFactor: 1.14, healthInsuranceBase: 120_000, useAutoInsurance: false,
      preservationAllowance: 500_000, defaultBreakMinutes: 90 };
    const report = createAnnualForecast({ annualSalary: 39_000_000, annualDivisor: 13 }, configured);
    expect(report.settings).toEqual({
      ...configured,
      annualSalary: 39_000_000,
      annualDivisor: 13,
      baseSalary: 2_500_000,
      hourlyWage: 14_354.07,
    });
    expect(report.monthlyGross).toBe(3_000_000);
  });

  it('verifies payslip fixed base and allowance implied hours without altering hourly wage', () => {
    const forecast = createAnnualForecast({ annualSalary: 36_000_000, annualDivisor: 12 }, settings);
    const check = verifyPayslipAgainstAnnual(
      {
        grossPay: 3_500_000,
        totalDeduction: 400_000,
        overtimePay: 215_311, // ~10.0h at 14,354.07 * 1.5
        nightPay: 71_770, // ~10.0h at 14,354.07 * 0.5
        holidayPay: 107_656, // ~5.0h at 14,354.07 * 1.5
        holidayOvertimePay: 105_263, // ~3.7h at 14,354.07 * 2.0
      },
      forecast,
      settings,
    );
    expect(check.status).toBe('match');
    expect(check.payslipNet).toBe(3_100_000);
    expect(check.payslipFixedBase).toBe(3_000_000);
    expect(check.fixedBaseDiff).toBe(0);
    expect(check.impliedHours.overtime).toBe(10);
    expect(check.impliedHours.night).toBe(10);
    expect(check.impliedHours.holiday).toBe(5);
    expect(check.impliedHours.holidayOvertime).toBe(3.7);

    const invalid = verifyPayslipAgainstAnnual(
      { grossPay: 1_000_000, totalDeduction: 100_000, overtimePay: 1_200_000, nightPay: 0, holidayPay: 0, holidayOvertimePay: 0 },
      forecast,
      settings,
    );
    expect(invalid.status).toBe('invalid_allowance');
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
    const textInputs = [...detail.matchAll(/<input\b[^>]*>/g)].filter(([tag]) => /\stype="text"/.test(tag));
    expect(textInputs).toHaveLength(7);
    expect(detail).toContain('지급총액 (원)');
    expect(detail).toContain('공제총액 (원)');
    expect(detail).toContain('연장수당 (원)');
    expect(detail).toContain('야간수당 (원)');
    expect(detail).toContain('휴일수당 (원)');
    expect(detail).toContain('휴일연장수당 (원)');
    expect(detail).not.toContain('역산');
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


  it('derives contractual hourly wage from payslip allowance total and weighted OT hours', () => {
    const forecast = createAnnualForecast({ annualSalary: 36_000_000, annualDivisor: 12 }, settings);
    const derived = verifyPayslipAgainstAnnual(
      {
        grossPay: 4_500_000,
        totalDeduction: 650_000,
        overtimePay: 1_200_000,
        nightPay: 100_000,
        holidayPay: 0,
        holidayOvertimePay: 200_000,
        weightedOtHours: 75,
      },
      forecast,
      settings,
    );
    expect(derived.allowanceTotal).toBe(1_500_000);
    expect(derived.derivedHourlyWage).toBe(20_000);
    expect(derived.hourlyWageUsed).toBe(20_000);

    const withoutHours = verifyPayslipAgainstAnnual(
      {
        grossPay: 4_500_000,
        totalDeduction: 650_000,
        overtimePay: 1_500_000,
        nightPay: 0,
        holidayPay: 0,
        holidayOvertimePay: 0,
        weightedOtHours: 0,
      },
      forecast,
      settings,
    );
    expect(withoutHours.derivedHourlyWage).toBeNull();
    expect(withoutHours.hourlyWageUsed).toBe(forecast.settings.hourlyWage);
  });
});
