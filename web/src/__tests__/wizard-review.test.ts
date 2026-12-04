import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createWizardResult, WizardView } from '../components/WizardView';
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
  it('gives a forecast, not an exact comparison, from the annual salary alone', () => {
    for (const mode of ['quick', 'detail'] as const) {
      const report = createWizardResult(mode, annualOnly, settings);
      expect(report.res.payslipFixedBase).toBe(3_000_000);
      expect(report.comparison).toBeNull();
      expect(report.hasTaxReference).toBe(false);
      expect(report.hasContractAndEnteredFixedPay).toBe(false);
    }
  });

  it('does not claim a full comparison just from gross pay or partial tax inputs', () => {
    const report = createWizardResult('detail', {
      ...annualOnly,
      grossPay: 3_000_000,
      incomeTax: 70_000,
    }, settings);
    expect(report.comparison).toBeNull();
    expect(report.hasTaxReference).toBe(true);
  });

  it('uses the given gross and deduction, including an explicit zero', () => {
    const slip = { ...annualOnly, grossPay: 3_000_000 };
    expect(createWizardResult('detail', slip, settings).comparison).toBeNull();
    expect(createWizardResult('detail', slip, settings, true).comparison?.actualNet).toBe(3_000_000);
    expect(createWizardResult('detail', {
      ...slip,
      totalDeduction: 350_000,
    }, settings).comparison?.actualNet).toBe(2_650_000);
  });

  it('keeps even a 1-won variance distinct from a real 0-won match', () => {
    const slip = { ...annualOnly, grossPay: 3_000_000 };
    const forecast = createWizardResult('detail', slip, settings);
    const matchingDeduction = slip.grossPay - forecast.res.simulatedLastMonthNetPay;
    expect(createWizardResult('detail', {
      ...slip, totalDeduction: matchingDeduction,
    }, settings).comparison?.diff).toBe(0);
    expect(createWizardResult('detail', {
      ...slip, totalDeduction: matchingDeduction + 1,
    }, settings).comparison?.diff).toBe(1);
  });

  it('does not offer to apply inconsistent total deductions', () => {
    const report = createWizardResult('detail', {
      ...annualOnly,
      grossPay: 3_000_000,
      totalDeduction: 3_000_001,
    }, settings);
    expect(report.invalidDeduction).toBe(true);
    expect(report.comparison).toBeNull();
    expect(report.canApply).toBe(false);
  });


  it('shows the selected split and uses the same gross/net preview figures as the annual-only report', () => {
    const configured = { ...settings, annualSalary: 39_000_000, annualDivisor: 13 };
    const expected = createWizardResult('quick', {
      ...annualOnly, annualSalary: configured.annualSalary, annualDivisor: 13,
    }, configured).res;
    const render = (showAfterTax: boolean) => renderToStaticMarkup(createElement(WizardView, {
      currentSettings: configured, showAfterTax, onShowAfterTaxChange: () => {},
      displayedMonthlyPay: 0, displayedHourlyWage: '0원', onApplySettings: () => {},
    }));
    const before = render(false), after = render(true);
    for (const divisor of [12, 13, 14, 16]) expect(before).toContain(`>${divisor}분할<`);
    expect(before).toContain('13분할 기준 · 월 세전');
    expect(before).toContain(formatWon(expected.contractMonthlyBase));
    expect(after).toContain('13분할 기준 · 월 예상 실수령');
    expect(after).toContain(formatWon(expected.zeroOvertimeNetPay));
    expect(expected.zeroOvertimeNetPay).toBeLessThan(expected.zeroOvertimeGrossPay);
    expect(expected.halfMonthBonusNetPay).toBeLessThan(expected.halfMonthBonusGrossPay);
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
