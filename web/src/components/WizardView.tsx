import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, ChevronDown } from 'lucide-react';
import { calibrateFromContractAndPayslip } from '../domain/calculator';
import { formatWon } from '../domain/formatters';
import {
  createEmptyCalibrationInput,
  getPayslipExtraPay,
  type PayslipCalibrationInput,
  type PayslipCalibrationResult,
  type SalarySettings,
} from '../domain/models';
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
  baseSalary: number;
  preservation: number;
  overtimePay: number;
  holidayPay: number;
  nightPay: number;
  overtimeHours: number;
  nightHours: number;
  holidayHours: number;
  holidayOvertimeHours: number;
  incomeTax: number;
  localIncomeTax: number;
  dependentsCount: number;
  childrenCount: number;
  nonTaxable: number;
  healthBase: number;
  healthLtc: number;
  nationalPension: number;
  employmentInsurance: number;
  unionFee: number;
}

function loadWizardDraft(s: SalarySettings): WizardDraft {
  const fallback: WizardDraft = {
    annualSalary: s.annualSalary,
    annualDivisor: s.annualDivisor,
    grossPay: 0,
    totalDeduction: 0,
    confirmZeroDeduction: false,
    baseSalary: s.baseSalary,
    preservation: s.preservationAllowance,
    overtimePay: 0,
    holidayPay: 0,
    nightPay: 0,
    overtimeHours: 0,
    nightHours: 0,
    holidayHours: 0,
    holidayOvertimeHours: 0,
    incomeTax: 0,
    localIncomeTax: 0,
    dependentsCount: s.dependentsCount,
    childrenCount: s.children8to20Count,
    nonTaxable: s.nonTaxableMonthly,
    healthBase: s.healthInsuranceBase,
    healthLtc: s.healthInsuranceLongTerm,
    nationalPension: s.nationalPension,
    employmentInsurance: 0,
    unionFee: s.unionFee,
  };
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(WIZARD_DRAFT_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WizardDraft>;
    return { ...fallback, ...parsed };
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

  // ── 직전 월급명세서 1~5블록 (로컬 자동 임시저장) ──
  const [grossPay, setGrossPay] = useState(initialDraft.grossPay);
  const [totalDeduction, setTotalDeduction] = useState(initialDraft.totalDeduction);
  const [confirmZeroDeduction, setConfirmZeroDeduction] = useState(initialDraft.confirmZeroDeduction);
  const [baseSalary, setBaseSalary] = useState(initialDraft.baseSalary);
  const [preservation, setPreservation] = useState(initialDraft.preservation);
  const [overtimePay, setOvertimePay] = useState(initialDraft.overtimePay);
  const [holidayPay, setHolidayPay] = useState(initialDraft.holidayPay);
  const [nightPay, setNightPay] = useState(initialDraft.nightPay);

  const [overtimeHours, setOvertimeHours] = useState(initialDraft.overtimeHours);
  const [nightHours, setNightHours] = useState(initialDraft.nightHours);
  const [holidayHours, setHolidayHours] = useState(initialDraft.holidayHours);
  const [holidayOvertimeHours, setHolidayOvertimeHours] = useState(
    initialDraft.holidayOvertimeHours,
  );

  const [incomeTax, setIncomeTax] = useState(initialDraft.incomeTax);
  const [localIncomeTax, setLocalIncomeTax] = useState(initialDraft.localIncomeTax);
  const [dependentsCount, setDependentsCount] = useState(initialDraft.dependentsCount);
  const [childrenCount, setChildrenCount] = useState(initialDraft.childrenCount);
  const [nonTaxable, setNonTaxable] = useState(initialDraft.nonTaxable);

  const [healthBase, setHealthBase] = useState(initialDraft.healthBase);
  const [healthLtc, setHealthLtc] = useState(initialDraft.healthLtc);
  const [nationalPension, setNationalPension] = useState(initialDraft.nationalPension);
  const [employmentInsurance, setEmploymentInsurance] = useState(initialDraft.employmentInsurance);
  const [unionFee, setUnionFee] = useState(initialDraft.unionFee);

  const [result, setResult] = useState<WizardResult | null>(null);

  useEffect(() => {
    if (!result) return;
    reportRef.current?.focus({ preventScroll: true });
    reportRef.current?.scrollIntoView({ block: 'start' });
  }, [result]);

  const effectiveDivisor = useCustomDivisor
    ? Math.min(24, Math.max(1, Math.trunc(customDivisor) || 12))
    : annualDivisor;

  const saveDraft = (draft: WizardDraft) => {
    try {
      window.localStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage quota
    }
  };

  useEffect(() => {
    setResult(null);
    saveDraft({
      annualSalary,
      annualDivisor: effectiveDivisor,
      grossPay,
      totalDeduction,
      confirmZeroDeduction,
      baseSalary,
      preservation,
      overtimePay,
      holidayPay,
      nightPay,
      overtimeHours,
      nightHours,
      holidayHours,
      holidayOvertimeHours,
      incomeTax,
      localIncomeTax,
      dependentsCount,
      childrenCount,
      nonTaxable,
      healthBase,
      healthLtc,
      nationalPension,
      employmentInsurance,
      unionFee,
    });
  }, [
    annualSalary,
    effectiveDivisor,
    grossPay,
    totalDeduction,
    confirmZeroDeduction,
    baseSalary,
    preservation,
    overtimePay,
    holidayPay,
    nightPay,
    overtimeHours,
    nightHours,
    holidayHours,
    holidayOvertimeHours,
    incomeTax,
    localIncomeTax,
    dependentsCount,
    childrenCount,
    nonTaxable,
    healthBase,
    healthLtc,
    nationalPension,
    employmentInsurance,
    unionFee,
  ]);

  // Both the inline forecast and the report use the same annual-only input.
  const quickEstimate = useMemo(() => {
    if (annualSalary <= 0) return null;
    const input: PayslipCalibrationInput = {
      ...createEmptyCalibrationInput(),
      annualSalary,
      annualDivisor: effectiveDivisor,
      dependentsCount: currentSettings.dependentsCount,
      children8to20Count: currentSettings.children8to20Count,
      nonTaxableMonthly: currentSettings.nonTaxableMonthly,
    };
    return createWizardResult('quick', input, currentSettings);
  }, [annualSalary, effectiveDivisor, currentSettings]);

  const handleQuickEstimate = () => {
    if (quickEstimate) setResult(quickEstimate);
  };

  const handleCalculatePayslip = () => {
    const input: PayslipCalibrationInput = {
      annualSalary,
      annualDivisor: effectiveDivisor,
      grossPay,
      totalDeduction,
      baseSalary,
      preservationAllowance: preservation,
      overtimePay,
      holidayPay,
      nightPay,
      overtimeHours,
      nightHours,
      holidayHours,
      holidayOvertimeHours,
      incomeTax,
      localIncomeTax,
      dependentsCount: Math.min(11, Math.max(1, Math.trunc(dependentsCount) || 1)),
      children8to20Count: Math.max(0, Math.trunc(childrenCount)),
      healthInsuranceBase: healthBase,
      healthInsuranceLongTerm: healthLtc,
      nationalPension,
      employmentInsurance,
      unionFee,
      nonTaxableMonthly: nonTaxable,
    };
    setResult(createWizardResult('detail', input, currentSettings, confirmZeroDeduction));
  };

  const renderReport = () => result && (
    <div ref={reportRef} tabIndex={-1} className="scroll-mt-24 focus:outline-none">
      <CalibrationReport
        result={result}
        showAfterTax={showAfterTax}
        onApply={() => onApplySettings(result.res.derivedSettings)}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      {/* 현재 적용 중인 급여 요약 */}
      <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-slate-300">
              현재 적용된 급여
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <span className="tabular-nums text-base font-extrabold text-white">
                {showAfterTax ? '월 예상 실수령' : '월 세전 고정급'} {formatWon(displayedMonthlyPay)}
              </span>
              <span className="tabular-nums text-xs font-semibold text-emerald-400">
                시급 {displayedHourlyWage}
              </span>
            </div>
          </div>

          <PayDisplayToggle
            idPrefix="btn-wizard"
            showAfterTax={showAfterTax}
            onShowAfterTaxChange={onShowAfterTaxChange}
          />
        </div>
        <p className="app-help mt-2">
          연봉만으로 예상액을 볼 수 있어요. 직전 월급명세서가 있으면 계산값과 비교할 수 있어요.
          입력 내용은 이 기기에 임시 저장돼요.
        </p>
      </section>

      {/* 단일 통합 화면: 근로계약서 연봉 + 직전 월급명세서 5블록 */}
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
                ? quickEstimate.res.zeroOvertimeNetPay
                : quickEstimate.res.contractMonthlyBase)}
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
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-200"
          >
            <Calculator className="h-4 w-4" aria-hidden="true" />
            예상액 보기
          </button>
        </WizardCard>

        {result?.mode === 'quick' && renderReport()}

        <details className="group rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-white [&::-webkit-details-marker]:hidden">
            <span>명세서로 정밀 검산 <span className="ml-1 text-xs font-medium text-slate-300">선택</span></span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-300 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-3 space-y-3.5">
            <WizardCard
              title="1. 직전 명세서 합계"
              subtitle="지급총액과 공제총액을 모두 입력하면 실제 실수령액과 비교합니다."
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
              {totalDeduction === 0 && (
                <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    className="size-4 accent-emerald-500"
                    checked={confirmZeroDeduction}
                    onChange={(event) => setConfirmZeroDeduction(event.target.checked)}
                  />
                  명세서 공제총액이 실제로 0원이에요
                </label>
              )}
            </WizardCard>

            <WizardCard
              title="2. 지급 내역 (선택)"
              subtitle="명세서에 따로 적힌 수당은 각각 입력해 주세요. 한 줄로 합쳐 적혔다면 연장수당에 합계만 입력하고 휴일·야간은 비워 주세요."
            >
              <MoneyInput label="기준급 (원)" value={baseSalary} onChange={setBaseSalary} />
              <MoneyInput
                label="보전수당 (원, 없으면 비움)"
                value={preservation}
                onChange={setPreservation}
              />
              <MoneyInput label="연장수당 (원)" value={overtimePay} onChange={setOvertimePay} />
              <MoneyInput label="휴일수당 (원)" value={holidayPay} onChange={setHolidayPay} />
              <MoneyInput label="야간수당 (원)" value={nightPay} onChange={setNightPay} />
              {getPayslipExtraPay({ overtimePay, holidayPay, nightPay }) > 0 && (
                <ReportRow label="입력한 연장·휴일·야간수당 합계" value={formatWon(getPayslipExtraPay({ overtimePay, holidayPay, nightPay }))} />
              )}
            </WizardCard>

            <WizardCard
              title="3. 4종 연장 시간 (통상시급 자동 역산 · 선택)"
              subtitle="연장(1.5배)·야간(+0.5배)·휴일(1.5배)·휴일연장(2.0배) 시간으로 통상시급 1.0배를 역산합니다."
            >
              <div className="grid grid-cols-2 gap-2.5">
                <DecimalInput
                  label="연장 (1.5배)"
                  value={overtimeHours}
                  onChange={setOvertimeHours}
                  suffix="h"
                />
                <DecimalInput
                  label="야간 (+0.5배)"
                  value={nightHours}
                  onChange={setNightHours}
                  suffix="h"
                />
                <DecimalInput
                  label="휴일 (1.5배)"
                  value={holidayHours}
                  onChange={setHolidayHours}
                  suffix="h"
                />
                <DecimalInput
                  label="휴일연장 (2.0배)"
                  value={holidayOvertimeHours}
                  onChange={setHolidayOvertimeHours}
                  suffix="h"
                />
              </div>
            </WizardCard>

            <WizardCard
              title="4. 세금 (2026 국세청 간이세액표 자동 판정 · 선택)"
              subtitle="직전 소득세를 입력하면 80% / 100% / 120% 원천징수 구간과 보정 계수를 자동 산출합니다."
            >
              <div className="grid grid-cols-2 gap-2.5">
                <MoneyInput label="소득세 (원)" value={incomeTax} onChange={setIncomeTax} />
                <MoneyInput
                  label="지방소득세 (원)"
                  value={localIncomeTax}
                  onChange={setLocalIncomeTax}
                />
                <DecimalInput
                  label="부양가족 (본인포함)"
                  value={dependentsCount}
                  onChange={setDependentsCount}
                  integerOnly
                  suffix="명"
                />
                <DecimalInput
                  label="8~20세 자녀 수"
                  value={childrenCount}
                  onChange={setChildrenCount}
                  integerOnly
                  suffix="명"
                />
              </div>
              <MoneyInput
                label="월 비과세액 (식대 등, 없으면 0)"
                value={nonTaxable}
                onChange={setNonTaxable}
              />
            </WizardCard>

            <WizardCard
              title="5. 4대보험 · 회비 (선택)"
              subtitle="비워두면 2026 표준 요율로 자동 계산되고, 입력하면 명세서 고정 공제액으로 맞춰집니다."
            >
              <div className="grid grid-cols-2 gap-2.5">
                <MoneyInput label="건강보험료 (원)" value={healthBase} onChange={setHealthBase} />
                <MoneyInput label="노인장기 건보 (원)" value={healthLtc} onChange={setHealthLtc} />
                <MoneyInput
                  label="국민연금 (원)"
                  value={nationalPension}
                  onChange={setNationalPension}
                />
                <MoneyInput
                  label="고용보험료 (원)"
                  value={employmentInsurance}
                  onChange={setEmploymentInsurance}
                />
              </div>
              <MoneyInput label="회비 / 기타 고정공제 (원)" value={unionFee} onChange={setUnionFee} />
            </WizardCard>

            <button
              id="btn-wizard-calculate"
              type="button"
              onClick={handleCalculatePayslip}
              disabled={Math.max(annualSalary, grossPay, baseSalary, preservation) <= 0}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-200"
            >
              <Calculator className="h-4 w-4" />
              <span>입력한 조건으로 계산</span>
            </button>
            {result?.mode === 'detail' && renderReport()}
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
    <div className="grid grid-cols-5 gap-1.5">
      {[12, 13, 14, 16].map((div) => (
        <button
          key={div}
          type="button"
          onClick={() => onSelectFixed(div)}
          aria-pressed={!useCustomDivisor && annualDivisor === div}
          className={`min-h-11 rounded-lg py-2 text-xs font-bold transition ${
            !useCustomDivisor && annualDivisor === div
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
              : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8'
          }`}
        >
          {div}분할
        </button>
      ))}
      <button
        type="button"
        onClick={onSelectCustom}
        aria-pressed={useCustomDivisor}
        className={`min-h-11 rounded-lg py-2 text-xs font-bold transition ${
          useCustomDivisor
            ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
            : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8'
        }`}
      >
        직접
      </button>
    </div>
  );
}

interface WizardResult {
  mode: 'quick' | 'detail';
  res: PayslipCalibrationResult;
  comparison: { actualNet: number; diff: number } | null;
  hasContractAndEnteredFixedPay: boolean;
  hasTaxReference: boolean;
  invalidDeduction: boolean;
  canApply: boolean;
}

export function createWizardResult(
  mode: WizardResult['mode'],
  input: PayslipCalibrationInput,
  currentSettings: SalarySettings,
  confirmZeroDeduction = false,
): WizardResult {
  const res = calibrateFromContractAndPayslip(input, currentSettings);
  const isDetailed = mode === 'detail';
  const invalidDeduction = isDetailed && input.grossPay > 0 && input.totalDeduction > input.grossPay;
  const canCompare = isDetailed && input.grossPay > 0 && !invalidDeduction &&
    (input.totalDeduction > 0 || (input.totalDeduction === 0 && confirmZeroDeduction));
  const actualNet = input.grossPay - input.totalDeduction;

  return {
    mode,
    res,
    comparison: canCompare ? { actualNet, diff: res.simulatedLastMonthNetPay - actualNet } : null,
    hasContractAndEnteredFixedPay: isDetailed && input.annualSalary > 0 &&
      (input.baseSalary > 0 || input.preservationAllowance > 0),
    hasTaxReference: isDetailed && input.incomeTax > 0 &&
      Math.max(0, (input.grossPay || res.payslipFixedBase + getPayslipExtraPay(input)) - input.nonTaxableMonthly) >= 1_060_000,
    invalidDeduction,
    canApply: !invalidDeduction && (isDetailed || !currentSettings.isConfigured),
  };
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
  const { mode, res, comparison, hasContractAndEnteredFixedPay, hasTaxReference, invalidDeduction } = result;
  const exactMatch = comparison?.diff === 0;
  const mismatch = comparison !== null && !exactMatch;

  return (
    <section
      aria-labelledby="wizard-result-title"
      className={`rounded-2xl bg-[#0a1f24] p-4 ring-1 ${mismatch ? 'ring-amber-400/50' : 'ring-emerald-500/50'}`}
    >
      <div className="flex items-center gap-2">
        {exactMatch ? (
          <CheckCircle2 className="h-5 w-5 text-emerald-400" aria-hidden="true" />
        ) : mismatch ? (
          <AlertTriangle className="h-5 w-5 text-amber-300" aria-hidden="true" />
        ) : (
          <Calculator className="h-5 w-5 text-sky-300" aria-hidden="true" />
        )}
        <h3 id="wizard-result-title" className={`text-sm font-bold ${mismatch ? 'text-amber-300' : 'text-emerald-300'}`}>
          {exactMatch ? '입력한 명세서 실수령액과 일치' : mismatch ? '명세서 대조 결과 · 차이 있음' : '예상 급여 · 명세서 미검산'}
        </h3>
      </div>
      {!comparison && (
        <p className="app-help mt-2">
          {invalidDeduction
            ? '공제총액이 지급총액보다 커요. 명세서의 두 금액을 확인해 주세요.'
            : mode === 'quick'
              ? '연봉과 분할 기준에 따른 추정치예요. 명세서 수치와 비교하지 않았어요.'
              : '명세서 지급총액과 공제총액을 모두 입력해야 실제 금액과 비교할 수 있어요.'}
        </p>
      )}

      <div className="mt-3 space-y-2 text-xs">
        <ReportRow label="월 고정 기본임금" value={formatWon(res.payslipFixedBase)} bold />
        {hasContractAndEnteredFixedPay && (
          <ReportRow
            label="계약서 월 환산액 대비"
            value={
              res.contractVsPayslipDiff === 0
                ? `계약서 ÷${res.derivedSettings.annualDivisor} 일치`
                : `계약서 대비 ${res.contractVsPayslipDiff > 0 ? '+' : '-'}${formatWon(Math.abs(res.contractVsPayslipDiff))}`
            }
            valueClass="text-sky-300"
          />
        )}
        <ReportRow
          label="산출된 통상시급 (1.0배)"
          value={`${res.derivedHourlyWage.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`}
          bold
          valueClass="text-emerald-400"
        />
        <ReportRow
          label="  · 시급 산출 방식"
          value={
            res.usedOvertimeReverseCalc
              ? `명세서 4종 역산 (환산 ${res.weightedExtraHours.toFixed(2)}h)`
              : '표준 월 209h 기준'
          }
        />
        <ReportRow
          label="소득세 계산 기준"
          value={
            !hasTaxReference
              ? `${res.matchedWithholdingPercent}% (기본값)`
              : Math.abs(res.taxCalibrationFactor - 1.0) < 0.001
                ? `${res.matchedWithholdingPercent}% (입력값 기준 추정)`
                : `${res.matchedWithholdingPercent}% × 보정 ${res.taxCalibrationFactor.toFixed(4)}`
          }
          valueClass="text-sky-300"
        />
        <ReportRow
          label="고용보험 요율"
          value={`${(res.detectedEmploymentRate * 100).toFixed(2)}%`}
        />

        {comparison && (
          <div className="space-y-2 border-t border-emerald-900/60 pt-2">
            <ReportRow label="명세서 실수령액" value={formatWon(comparison.actualNet)} bold />
            <ReportRow label="같은 급여 조건으로 계산한 금액" value={formatWon(res.simulatedLastMonthNetPay)} />
            <ReportRow
              label="명세서와의 차이"
              value={comparison.diff === 0 ? '0원' : `${comparison.diff > 0 ? '+' : '-'}${formatWon(Math.abs(comparison.diff))}`}
              valueClass={exactMatch ? 'text-emerald-400' : 'text-amber-300'}
            />
          </div>
        )}

        <div className="my-2 border-t border-emerald-900/60" />

        <ReportRow
          label={showAfterTax ? '월 예상 실수령 (잔업 없음)' : '월 세전 예상액 (잔업 없음)'}
          value={formatWon(showAfterTax ? res.zeroOvertimeNetPay : res.zeroOvertimeGrossPay)}
          bold
          valueClass="text-sky-300"
        />
        <ReportRow
          label={`상여 0.5개월 포함 예상 (${showAfterTax ? '세후' : '세전'})`}
          value={formatWon(showAfterTax ? res.halfMonthBonusNetPay : res.halfMonthBonusGrossPay)}
          valueClass="text-amber-300"
        />
      </div>

      {res.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-emerald-900/60 pt-2.5 text-[11px] text-rose-300">
          {res.warnings.map((w, i) => (
            <li key={i}>• {w}</li>
          ))}
        </ul>
      )}

      {result.canApply && (
      <button
        id="btn-wizard-apply"
        type="button"
        onClick={onApply}
        className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
      >
        {mode === 'quick' ? '이 예상 설정으로 시작하기' : '이 급여 프로필로 저장하기'}
      </button>
      )}
    </section>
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
    <section className="space-y-3 rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
      <div>
        <h3 className="text-sm font-bold text-sky-300">{title}</h3>
        <p className="app-help mt-1">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

function ReportRow({
  label,
  value,
  bold = false,
  valueClass = 'text-white',
}: {
  label: string;
  value: string;
  bold?: boolean;
  valueClass?: string;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-baseline gap-2">
      <span className={`app-wrap ${bold ? 'font-bold text-white' : 'text-slate-300'}`}>{label}</span>
      <span className={`app-wrap text-right tabular-nums ${bold ? 'font-bold' : 'font-medium'} ${valueClass}`}>
        {value}
      </span>
    </div>
  );
}
