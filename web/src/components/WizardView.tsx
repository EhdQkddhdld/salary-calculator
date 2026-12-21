import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { calculatePeriodSummary, deriveFromAnnualSalary, getBillingPeriod, localDateFromMillis } from '../domain/calculator';
import { formatWon, formatWonPlain } from '../domain/formatters';
import type { SalarySettings } from '../domain/models';
import { DecimalInput, MoneyInput } from './FormControls';
import { PayDisplayToggle } from './PayDisplayToggle';
import { WIZARD_DRAFT_KEY } from '../storage/stateStore';

interface WizardViewProps {
  currentSettings: SalarySettings;
  showAfterTax: boolean;
  onShowAfterTaxChange: (showAfterTax: boolean) => void;
  displayedMonthlyPay: number;
  displayedHourlyWage: string;
  onApplySettings: (settings: SalarySettings, stayOnTab?: boolean) => void;
}

interface WizardDraft {
  annualSalary: number;
  annualDivisor: number;
  grossPay: number;
  totalDeduction: number;
  confirmZeroDeduction: boolean;
  overtimePay: number;
  nightPay: number;
  holidayPay: number;
  holidayOvertimePay: number;
  weightedOtHours: number;
}

function loadWizardDraft(s: SalarySettings): WizardDraft {
  const fallback: WizardDraft = {
    annualSalary: s.annualSalary,
    annualDivisor: s.annualDivisor,
    grossPay: 0,
    totalDeduction: 0,
    confirmZeroDeduction: false,
    overtimePay: 0,
    nightPay: 0,
    holidayPay: 0,
    holidayOvertimePay: 0,
    weightedOtHours: 0,
  };
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(WIZARD_DRAFT_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    const sanitized: Record<string, unknown> = { ...fallback };
    for (const [k, defVal] of Object.entries(fallback)) {
      const v = parsed[k];
      if (typeof defVal === 'number' && typeof v === 'number' && Number.isFinite(v)) {
        sanitized[k] = v;
      } else if (typeof defVal === 'boolean' && typeof v === 'boolean') {
        sanitized[k] = v;
      } else if (typeof defVal === 'string' && typeof v === 'string') {
        sanitized[k] = v;
      }
    }
    return sanitized as unknown as WizardDraft;
  } catch {
    return fallback;
  }
}

export function WizardView({
  currentSettings,
  showAfterTax,
  onShowAfterTaxChange,
  displayedMonthlyPay,
  displayedHourlyWage,
  onApplySettings,
}: WizardViewProps) {
  const reportRef = useRef<HTMLDivElement>(null);

  const [initialDraft] = useState<WizardDraft>(() => loadWizardDraft(currentSettings));

  // ── 근로계약서 연봉 상태 ──
  const [annualSalary, setAnnualSalary] = useState(initialDraft.annualSalary);
  const [annualDivisor, setAnnualDivisor] = useState(initialDraft.annualDivisor);
  const [useCustomDivisor, setUseCustomDivisor] = useState(
    ![12, 13, 14, 16].includes(initialDraft.annualDivisor),
  );
  const [customDivisor, setCustomDivisor] = useState(initialDraft.annualDivisor);

  // ── 직전 명세서 합계 + 수당별 금액 (로컬 자동 임시저장) ──
  const [grossPay, setGrossPay] = useState(initialDraft.grossPay);
  const [totalDeduction, setTotalDeduction] = useState(initialDraft.totalDeduction);
  const [confirmZeroDeduction, setConfirmZeroDeduction] = useState(initialDraft.confirmZeroDeduction);
  const [overtimePay, setOvertimePay] = useState(initialDraft.overtimePay);
  const [nightPay, setNightPay] = useState(initialDraft.nightPay);
  const [holidayPay, setHolidayPay] = useState(initialDraft.holidayPay);
  const [holidayOvertimePay, setHolidayOvertimePay] = useState(initialDraft.holidayOvertimePay);
  const [weightedOtHours, setWeightedOtHours] = useState(initialDraft.weightedOtHours);
  const [result, setResult] = useState<WizardResult | null>(null);

  useEffect(() => {
    if (!result) return;
    reportRef.current?.focus({ preventScroll: true });
    reportRef.current?.scrollIntoView({ block: 'start' });
  }, [result]);

  const effectiveDivisor = useCustomDivisor
    ? Math.min(24, Math.max(1, Math.trunc(customDivisor) || 12))
    : annualDivisor;

  useEffect(() => {
    setResult(null);
  }, [annualSalary, effectiveDivisor, currentSettings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify({
        ...initialDraft,
        annualSalary,
        annualDivisor: effectiveDivisor,
        grossPay,
        totalDeduction,
        confirmZeroDeduction,
        overtimePay,
        nightPay,
        holidayPay,
        holidayOvertimePay,
        weightedOtHours,
      }));
    } catch {
      // ignore storage quota
    }
  }, [
    initialDraft,
    annualSalary,
    effectiveDivisor,
    grossPay,
    totalDeduction,
    confirmZeroDeduction,
    overtimePay,
    nightPay,
    holidayPay,
    holidayOvertimePay,
    weightedOtHours,
  ]);

  const payslip = comparePayslipTotals(grossPay, totalDeduction, confirmZeroDeduction);

  // Both the inline forecast and the report use the same annual-only input.
  const quickEstimate = useMemo(() => {
    if (annualSalary <= 0) return null;
    return createAnnualForecast({ annualSalary, annualDivisor: effectiveDivisor }, currentSettings);
  }, [annualSalary, effectiveDivisor, currentSettings]);

  const payslipCheck = useMemo(() => {
    if (payslip.status !== 'valid') return null;
    return verifyPayslipAgainstAnnual(
      {
        grossPay,
        totalDeduction,
        overtimePay,
        nightPay,
        holidayPay,
        holidayOvertimePay,
        weightedOtHours,
      },
      quickEstimate,
      currentSettings,
    );
  }, [
    payslip.status,
    grossPay,
    totalDeduction,
    overtimePay,
    nightPay,
    holidayPay,
    holidayOvertimePay,
    weightedOtHours,
    quickEstimate,
    currentSettings,
  ]);

  const handleQuickEstimate = () => {
    if (quickEstimate) setResult(quickEstimate);
  };

  const renderReport = () => result && (
    <div ref={reportRef} tabIndex={-1} className="scroll-mt-24 focus:outline-none">
      <CalibrationReport
        result={result}
        showAfterTax={showAfterTax}
        onApply={() => onApplySettings(result.settings)}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      {/* 현재 적용 중인 급여: 주인공 금액 48px 800 (오른쪽 창 40px) */}
      <section aria-label="현재 적용된 급여">
        <div className="ds-rowflex">
          <span className="ds-lbl">{showAfterTax ? '월 예상 실수령' : '월 세전 고정급'}</span>
          <PayDisplayToggle
            idPrefix="btn-wizard"
            showAfterTax={showAfterTax}
            onShowAfterTaxChange={onShowAfterTaxChange}
          />
        </div>
        <div id="wizard-current-pay" className="ds-hero ds-hero-48">
          {formatWonPlain(displayedMonthlyPay)}<span className="ds-u">원</span>
        </div>
        <p className="ds-cap ds-tnum mt-2">
          시급 {displayedHourlyWage} ({showAfterTax ? '세후' : '세전'}) · 현재 적용된 급여
        </p>
        <p className="ds-cap mt-1">
          연봉으로 예상액을 계산하고, 직전 명세서의 지급·공제·수당 금액으로 연봉과 일치하는지 대조한 뒤 저장할 수 있어요.
          입력 내용은 이 기기에 임시 저장돼요.
        </p>
      </section>

      {/* 단일 통합 화면: 근로계약서 연봉 + 직전 명세서 대조 */}
      <div className="space-y-3.5">
        <WizardCard
          title="연봉으로 빠르게 계산"
          subtitle="계약 연봉과 연봉을 나눠 받는 횟수를 입력하세요."
        >
          <MoneyInput label="계약 연봉 (원)" value={annualSalary} onChange={setAnnualSalary} />
          {quickEstimate && (
            <div aria-live="polite" className="tabular-nums text-xs font-medium text-sky-300">
              {effectiveDivisor}분할 기준 · {showAfterTax ? '월 예상 실수령' : '월 세전'}{' '}
              {formatWon(showAfterTax
                ? quickEstimate.monthlyNet
                : quickEstimate.monthlyGross)}
            </div>
          )}
          <DivisorChips
            annualDivisor={annualDivisor}
            useCustomDivisor={useCustomDivisor}
            onSelectFixed={(div) => {
              setUseCustomDivisor(false);
              setAnnualDivisor(div);
            }}
            onSelectCustom={() => setUseCustomDivisor(true)}
          />
          {useCustomDivisor && (
            <DecimalInput
              label="직접 분할 수 (1~24)"
              value={customDivisor}
              onChange={setCustomDivisor}
              integerOnly
              suffix="분할"
            />
          )}
          <button
            id="btn-wizard-quick-estimate"
            type="button"
            disabled={annualSalary <= 0}
            onClick={handleQuickEstimate}
            className="ds-btn disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-200"
          >
            예상액 보기
          </button>
        </WizardCard>

        {renderReport()}

        <details className="group border-y border-[var(--line)]">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 text-base text-[var(--text)] [&::-webkit-details-marker]:hidden">
            <span>명세서로 정밀 검산 <span className="ml-1 text-caption text-[var(--text2)]">선택</span></span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-300 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-3 space-y-3.5">
            <WizardCard
              title="직전 명세서 대조"
              subtitle="지급총액·공제총액과 수당 금액을 대조하고, 명세서 할증 시간계를 입력하면 회사 약정통상시급(1.0배)을 자동 계산해 저장해요."
            >
              <div className="grid grid-cols-2 gap-2.5">
                <MoneyInput label="지급총액 (원)" value={grossPay} onChange={setGrossPay} />
                <MoneyInput
                  label="공제총액 (원)"
                  value={totalDeduction}
                  onChange={(amount) => {
                    setTotalDeduction(amount);
                    setConfirmZeroDeduction(false);
                  }}
                />
              </div>
              {totalDeduction === 0 && grossPay > 0 && (
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    className="size-4 accent-emerald-500"
                    checked={confirmZeroDeduction}
                    onChange={(event) => setConfirmZeroDeduction(event.target.checked)}
                  />
                  명세서 공제총액이 실제로 0원이에요
                </label>
              )}

              <div className="pt-1">
                <div className="mb-2 text-xs font-semibold text-slate-300">
                  수당별 금액 <span className="font-normal text-slate-400">(선택 · 있는 항목만 입력)</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <MoneyInput label="연장수당 (원)" value={overtimePay} onChange={setOvertimePay} />
                  <MoneyInput label="야간수당 (원)" value={nightPay} onChange={setNightPay} />
                  <MoneyInput label="휴일수당 (원)" value={holidayPay} onChange={setHolidayPay} />
                  <MoneyInput label="휴일연장수당 (원)" value={holidayOvertimePay} onChange={setHolidayOvertimePay} />
                </div>
              </div>

              <div className="pt-1">
                <DecimalInput
                  label="명세서 할증 시간계 (선택 · 약정통상시급 자동 계산)"
                  value={weightedOtHours}
                  onChange={(v) => setWeightedOtHours(Math.max(0, v))}
                  suffix="시간"
                  compact
                  maxDecimals={2}
                />
                <p className="mt-1 text-caption text-slate-400">
                  명세서 근태정보의 시간계(연장·야간·휴일·휴일연장 할증 합산)를 넣으면 수당 합계 ÷ 시간계로 회사 약정통상시급을 자동 계산해요.
                </p>
              </div>

              <div aria-live="polite" className="space-y-2.5">
                {payslip.status === 'invalid' ? (
                  <p className="text-xs text-amber-300">공제총액이 지급총액보다 커요. 두 금액을 확인해 주세요.</p>
                ) : payslipCheck ? (
                  <PayslipVerificationCard
                    check={payslipCheck}
                    canSave={
                      payslipCheck.status !== 'invalid_allowance' &&
                      (quickEstimate !== null || payslipCheck.derivedHourlyWage !== null)
                    }
                    onSave={() => {
                      const base = quickEstimate?.settings ?? { ...currentSettings, isConfigured: true };
                      const nextHourly = payslipCheck.derivedHourlyWage ?? base.hourlyWage;
                      onApplySettings({ ...base, hourlyWage: nextHourly });
                    }}
                  />
                ) : null}
              </div>
            </WizardCard>
          </div>
        </details>
      </div>
    </div>
  );
}

function DivisorChips({
  annualDivisor,
  useCustomDivisor,
  onSelectFixed,
  onSelectCustom,
}: {
  annualDivisor: number;
  useCustomDivisor: boolean;
  onSelectFixed: (div: number) => void;
  onSelectCustom: () => void;
}) {
  return (
    <div className="ds-chips">
      {[12, 13, 14, 16].map((div) => (
        <button
          key={div}
          type="button"
          onClick={() => onSelectFixed(div)}
          aria-pressed={!useCustomDivisor && annualDivisor === div}
          className="ds-chip !min-h-12"
        >
          {div}분할
        </button>
      ))}
      <button
        type="button"
        onClick={onSelectCustom}
        aria-pressed={useCustomDivisor}
        className="ds-chip !min-h-12"
      >
        직접
      </button>
    </div>
  );
}

interface WizardResult {
  settings: SalarySettings;
  monthlyGross: number;
  monthlyNet: number;
}

export function comparePayslipTotals(
  grossPay: number,
  totalDeduction: number,
  confirmZeroDeduction = false,
): { status: 'incomplete' | 'invalid' } | { status: 'valid'; net: number } {
  if (grossPay <= 0 || !Number.isFinite(grossPay)) return { status: 'incomplete' };
  if (!Number.isFinite(totalDeduction) || totalDeduction < 0 || totalDeduction > grossPay) {
    return { status: 'invalid' };
  }
  if (totalDeduction === 0 && !confirmZeroDeduction) return { status: 'incomplete' };
  return { status: 'valid', net: grossPay - totalDeduction };
}

export function createAnnualForecast(
  input: Pick<SalarySettings, 'annualSalary' | 'annualDivisor'>,
  currentSettings: SalarySettings,
): WizardResult {
  const annualDivisor = Math.min(24, Math.max(1, Math.trunc(input.annualDivisor) || 12));
  const annualSalary = Math.max(0, Math.round(input.annualSalary));
  const { monthlyBase, hourlyWage } = deriveFromAnnualSalary(annualSalary, annualDivisor, currentSettings.nonTaxableMonthly);
  const preservationAllowance = Math.min(monthlyBase, currentSettings.preservationAllowance);
  const settings: SalarySettings = {
    ...currentSettings,
    isConfigured: true,
    annualSalary,
    annualDivisor,
    baseSalary: monthlyBase - preservationAllowance,
    preservationAllowance,
    hourlyWage,
  };
  const period = getBillingPeriod(localDateFromMillis(Date.now()), settings.periodStartDay);
  const summary = calculatePeriodSummary([], period, settings);
  return { settings, monthlyGross: summary.grossPay, monthlyNet: summary.netPay };
}

function CalibrationReport({
  result,
  showAfterTax,
  onApply,
}: {
  result: WizardResult;
  showAfterTax: boolean;
  onApply: () => void;
}) {
  const { settings } = result;
  return (
    <section aria-labelledby="wizard-result-title">
      <h3 id="wizard-result-title" className="ds-cap">연봉 기준 예상 급여</h3>
      <p className="ds-cap mt-1">연봉과 분할 기준에 따른 추정치예요. 명세서 수치는 반영하지 않았어요.</p>
      <div className="mt-2">
        <ReportRow label="월 고정 기본임금" value={formatWon(result.monthlyGross)} bold />
        <ReportRow
          label="적용 시급 (세전)"
          value={`${settings.hourlyWage.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`}
          bold
        />
        <ReportRow
          label="  · 시급 산출 방식"
          value="표준 월 209h 기준"
        />
        <ReportRow label="소득세 계산 기준" value={`${settings.taxWithholdingPercent}% (현재 설정)`} />
        <ReportRow
          label="고용보험 요율"
          value={`${(settings.employmentInsuranceRate * 100).toFixed(2)}%`}
        />

        <ReportRow
          label={showAfterTax ? '월 예상 실수령' : '월 세전 예상액'}
          value={formatWon(showAfterTax ? result.monthlyNet : result.monthlyGross)}
          bold
        />
      </div>

      <p className="app-help mt-3">저장하면 연봉·분할수·월 고정급·시급이 함께 바뀌고, 홈·기록 금액도 새 시급으로 바로 연동돼요.</p>
      <button
        id="btn-wizard-apply"
        type="button"
        onClick={onApply}
        className="ds-btn mt-4"
      >
        예상급여 저장하기
      </button>
    </section>
  );
}

export interface PayslipCheckInput {
  grossPay: number;
  totalDeduction: number;
  overtimePay: number;
  nightPay: number;
  holidayPay: number;
  holidayOvertimePay: number;
  weightedOtHours?: number;
}

export interface PayslipVerificationResult {
  status: 'match' | 'higher' | 'lower' | 'no_annual' | 'invalid_allowance';
  payslipNet: number;
  effectiveDeductionRate: number;
  allowanceTotal: number;
  payslipFixedBase: number;
  annualMonthlyBase: number;
  fixedBaseDiff: number;
  expectedDeductionAtGross: number;
  deductionDiff: number;
  hourlyWageUsed: number;
  derivedHourlyWage: number | null;
  impliedHours: {
    overtime: number;
    night: number;
    holiday: number;
    holidayOvertime: number;
  };
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function verifyPayslipAgainstAnnual(
  input: PayslipCheckInput,
  annualForecast: WizardResult | null,
  currentSettings: SalarySettings,
): PayslipVerificationResult {
  const grossPay = Math.max(0, Math.round(input.grossPay));
  const totalDeduction = Math.max(0, Math.round(input.totalDeduction));
  const overtimePay = Math.max(0, Math.round(input.overtimePay));
  const nightPay = Math.max(0, Math.round(input.nightPay));
  const holidayPay = Math.max(0, Math.round(input.holidayPay));
  const holidayOvertimePay = Math.max(0, Math.round(input.holidayOvertimePay));
  const allowanceTotal = overtimePay + nightPay + holidayPay + holidayOvertimePay;
  const payslipNet = Math.max(0, grossPay - totalDeduction);
  const effectiveDeductionRate = grossPay > 0 ? round1((totalDeduction / grossPay) * 100) : 0;

  const baseSettings = annualForecast?.settings ?? currentSettings;
  const annualMonthlyBase = annualForecast?.monthlyGross ?? 0;
  const weightedOtHours = Math.max(0, input.weightedOtHours ?? 0);
  const derivedHourlyWage =
    allowanceTotal > 0 && weightedOtHours > 0
      ? Math.round((allowanceTotal / weightedOtHours) * 100) / 100
      : null;
  const hourlyWageUsed = derivedHourlyWage ?? baseSettings.hourlyWage;
  const payslipFixedBase = grossPay - allowanceTotal;
  const fixedBaseDiff = annualMonthlyBase > 0 ? payslipFixedBase - annualMonthlyBase : 0;

  const period = getBillingPeriod(localDateFromMillis(Date.now()), baseSettings.periodStartDay);
  const fixedBaseForCalc = Math.max(0, payslipFixedBase);
  const expectedSummary = calculatePeriodSummary(
    [],
    period,
    {
      ...baseSettings,
      baseSalary: fixedBaseForCalc,
      preservationAllowance: 0,
    },
    {
      adjustments: allowanceTotal > 0
        ? [{ id: 'verify-allowance', periodKey: period.key, label: '수당 합계', amount: allowanceTotal, isTaxable: true }]
        : [],
    },
  );
  const expectedDeductionAtGross = expectedSummary.totalDeduction;
  const deductionDiff = totalDeduction - expectedDeductionAtGross;

  const otMul = baseSettings.overtimeMultiplier || 1.5;
  const nightMul = baseSettings.nightAddMultiplier || 0.5;
  const holMul = baseSettings.holidayMultiplier || 1.5;
  const holOtMul = baseSettings.holidayOvertimeMultiplier || 2.0;
  const impliedHours = {
    overtime: hourlyWageUsed > 0 && overtimePay > 0 ? round1(overtimePay / (hourlyWageUsed * otMul)) : 0,
    night: hourlyWageUsed > 0 && nightPay > 0 ? round1(nightPay / (hourlyWageUsed * nightMul)) : 0,
    holiday: hourlyWageUsed > 0 && holidayPay > 0 ? round1(holidayPay / (hourlyWageUsed * holMul)) : 0,
    holidayOvertime:
      hourlyWageUsed > 0 && holidayOvertimePay > 0
        ? round1(holidayOvertimePay / (hourlyWageUsed * holOtMul))
        : 0,
  };

  let status: PayslipVerificationResult['status'];
  if (allowanceTotal > grossPay) {
    status = 'invalid_allowance';
  } else if (annualMonthlyBase <= 0) {
    status = 'no_annual';
  } else if (Math.abs(fixedBaseDiff) <= 10_000) {
    status = 'match';
  } else if (fixedBaseDiff > 0) {
    status = 'higher';
  } else {
    status = 'lower';
  }

  return {
    status,
    payslipNet,
    effectiveDeductionRate,
    allowanceTotal,
    payslipFixedBase,
    annualMonthlyBase,
    fixedBaseDiff,
    expectedDeductionAtGross,
    deductionDiff,
    hourlyWageUsed,
    derivedHourlyWage,
    impliedHours,
  };
}

function PayslipVerificationCard({
  check,
  canSave,
  onSave,
}: {
  check: PayslipVerificationResult;
  canSave: boolean;
  onSave: () => void;
}) {
  if (check.status === 'invalid_allowance') {
    return (
      <p className="rounded-xl bg-amber-950/50 p-3 text-xs text-amber-200 ring-1 ring-amber-500/40">
        수당별 금액 합계({formatWon(check.allowanceTotal)})가 지급총액보다 커요. 입력 금액을 확인해 주세요.
      </p>
    );
  }

  const diffSign = check.fixedBaseDiff > 0 ? '+' : '';
  const dedSign = check.deductionDiff > 0 ? '+' : '';
  const hasHours =
    check.impliedHours.overtime > 0 ||
    check.impliedHours.night > 0 ||
    check.impliedHours.holiday > 0 ||
    check.impliedHours.holidayOvertime > 0;

  return (
    <div className="space-y-2.5 rounded-xl bg-[var(--surface)] p-3.5 text-xs ring-1 ring-white/10">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-slate-200">연봉 · 명세서 대조 결과</span>
        {check.status === 'match' && (
          <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-caption font-bold text-emerald-300">
            연봉과 일치
          </span>
        )}
        {(check.status === 'higher' || check.status === 'lower') && (
          <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-caption font-bold text-amber-300">
            고정급 차이 있음
          </span>
        )}
      </div>

      <ReportRow
        label="명세서 실수령액"
        value={`${formatWon(check.payslipNet)} (공제 ${check.effectiveDeductionRate.toFixed(1)}%)`}
        bold
        valueClass="text-emerald-400"
      />

      {check.allowanceTotal > 0 && (
        <ReportRow label="입력한 수당 합계" value={formatWon(check.allowanceTotal)} />
      )}

      {check.derivedHourlyWage !== null && (
        <ReportRow
          label="계산된 약정통상시급 (1.0배)"
          value={`${check.derivedHourlyWage.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`}
          bold
          valueClass="text-emerald-400"
        />
      )}

      {check.annualMonthlyBase > 0 ? (
        <>
          <ReportRow label="명세서 월 고정급" value={formatWon(check.payslipFixedBase)} bold />
          <ReportRow label="연봉 기준 월 고정급" value={formatWon(check.annualMonthlyBase)} />
          <ReportRow
            label="고정급 차이"
            value={
              check.status === 'match'
                ? `일치 (${diffSign}${formatWon(check.fixedBaseDiff)})`
                : `${diffSign}${formatWon(check.fixedBaseDiff)}`
            }
            bold
            valueClass={check.status === 'match' ? 'text-emerald-400' : 'text-amber-300'}
          />
        </>
      ) : (
        <p className="text-slate-400">위에서 계약 연봉을 입력하면 월 고정급 일치 여부를 바로 대조해 줘요.</p>
      )}

      <ReportRow
        label="공제총액 vs 앱 예상"
        value={
          Math.abs(check.deductionDiff) <= 10_000
            ? `거의 일치 (${dedSign}${formatWon(check.deductionDiff)})`
            : `${dedSign}${formatWon(check.deductionDiff)}`
        }
        valueClass={Math.abs(check.deductionDiff) <= 10_000 ? 'text-sky-300' : 'text-amber-300'}
      />

      {hasHours && (
        <div className="space-y-1 border-t border-white/8 pt-2">
          <div className="font-semibold text-slate-300">
            시급 {Math.round(check.hourlyWageUsed).toLocaleString('ko-KR')}원 기준 환산 시간
          </div>
          {check.impliedHours.overtime > 0 && (
            <ReportRow label="  · 연장 (1.5배)" value={`약 ${check.impliedHours.overtime}시간`} valueClass="text-sky-300" />
          )}
          {check.impliedHours.night > 0 && (
            <ReportRow label="  · 야간 (0.5배)" value={`약 ${check.impliedHours.night}시간`} valueClass="text-sky-300" />
          )}
          {check.impliedHours.holiday > 0 && (
            <ReportRow label="  · 휴일 (1.5배)" value={`약 ${check.impliedHours.holiday}시간`} valueClass="text-sky-300" />
          )}
          {check.impliedHours.holidayOvertime > 0 && (
            <ReportRow label="  · 휴일연장 (2.0배)" value={`약 ${check.impliedHours.holidayOvertime}시간`} valueClass="text-sky-300" />
          )}
        </div>
      )}

      {check.status === 'higher' && (
        <p className="app-help text-amber-200/90">
          명세서 고정급이 연봉 기준보다 높아요. 상여금·식대·기타수당이 포함됐는지 확인해 주세요.
        </p>
      )}
      {check.status === 'lower' && (
        <p className="app-help text-amber-200/90">
          명세서 고정급이 연봉 기준보다 낮아요. 분할수(12/13/14/16분할)나 일할계산 여부를 확인해 주세요.
        </p>
      )}

      <button
        id="btn-wizard-payslip-save"
        type="button"
        disabled={!canSave}
        onClick={onSave}
        className="mt-1 w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300"
      >
        {check.derivedHourlyWage !== null
          ? '약정통상시급 반영 · 급여 설정에 저장하기'
          : check.status === 'match'
            ? '검산 일치 확인 · 급여 설정에 저장하기'
            : '연봉 기준 급여 설정에 저장하기'}
      </button>
    </div>
  );
}

function WizardCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="ds-cap">{title}</h3>
        <p className="ds-cap">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

function ReportRow({
  label,
  value,
  bold = false,
  valueClass = '',
}: {
  label: string;
  value: string;
  bold?: boolean;
  valueClass?: string;
}) {
  return (
    <div className="ds-row">
      <span className="app-wrap min-w-0">{label.trim()}</span>
      <span className={`ds-v app-wrap text-right ${bold ? 'ds-amt' : ''} ${valueClass}`}>
        {value}
      </span>
    </div>
  );
}
