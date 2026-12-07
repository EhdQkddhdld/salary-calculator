import { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, ChevronDown } from 'lucide-react';
import { calibrateFromContractAndPayslip } from '../domain/calculator';
import { formatWon } from '../domain/formatters';
import {
  createEmptyCalibrationInput,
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
}

function loadWizardDraft(s: SalarySettings): WizardDraft {
  const fallback: WizardDraft = {
    annualSalary: s.annualSalary,
    annualDivisor: s.annualDivisor,
    grossPay: 0,
    totalDeduction: 0,
    confirmZeroDeduction: false,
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

  // ── 직전 명세서 합계 (로컬 자동 임시저장) ──
  const [grossPay, setGrossPay] = useState(initialDraft.grossPay);
  const [totalDeduction, setTotalDeduction] = useState(initialDraft.totalDeduction);
  const [confirmZeroDeduction, setConfirmZeroDeduction] = useState(initialDraft.confirmZeroDeduction);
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
      }));
    } catch {
      // ignore storage quota
    }
  }, [initialDraft, annualSalary, effectiveDivisor, grossPay, totalDeduction, confirmZeroDeduction]);

  const payslip = comparePayslipTotals(grossPay, totalDeduction, confirmZeroDeduction);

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
    return createAnnualForecast(input, currentSettings);
  }, [annualSalary, effectiveDivisor, currentSettings]);

  const handleQuickEstimate = () => {
    if (quickEstimate) setResult(quickEstimate);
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
          연봉으로 예상액을 보고, 직전 명세서의 두 합계로 실수령액을 확인할 수 있어요.
          입력 내용은 이 기기에 임시 저장돼요.
        </p>
      </section>

      {/* 단일 통합 화면: 근로계약서 연봉 + 직전 명세서 합계 */}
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

        {renderReport()}

        <details className="group rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-white [&::-webkit-details-marker]:hidden">
            <span>명세서로 정밀 검산 <span className="ml-1 text-xs font-medium text-slate-300">선택</span></span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-300 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-3 space-y-3.5">
            <WizardCard
              title="직전 명세서 합계"
              subtitle="지급총액에서 공제총액을 빼서 확인합니다. 시급이나 세금 설정은 바뀌지 않아요."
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
              <div aria-live="polite">
                {payslip.status === 'valid' ? (
                  <ReportRow label="명세서 실수령액" value={formatWon(payslip.net)} bold valueClass="text-emerald-400" />
                ) : payslip.status === 'invalid' ? (
                  <p className="text-xs text-amber-300">공제총액이 지급총액보다 커요. 두 금액을 확인해 주세요.</p>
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
  res: PayslipCalibrationResult;
  canApply: boolean;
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
  input: Pick<PayslipCalibrationInput, 'annualSalary' | 'annualDivisor' | 'dependentsCount' | 'children8to20Count' | 'nonTaxableMonthly'>,
  currentSettings: SalarySettings,
): WizardResult {
  const res = calibrateFromContractAndPayslip({
    ...createEmptyCalibrationInput(),
    annualSalary: input.annualSalary,
    annualDivisor: input.annualDivisor,
    dependentsCount: input.dependentsCount,
    children8to20Count: input.children8to20Count,
    nonTaxableMonthly: input.nonTaxableMonthly,
  }, currentSettings);
  return { res, canApply: !currentSettings.isConfigured };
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
  const { res } = result;
  return (
    <section aria-labelledby="wizard-result-title" className="rounded-2xl bg-[#0a1f24] p-4 ring-1 ring-emerald-500/50">
      <div className="flex items-center gap-2">
        <Calculator className="h-5 w-5 text-sky-300" aria-hidden="true" />
        <h3 id="wizard-result-title" className="text-sm font-bold text-emerald-300">연봉 기준 예상 급여</h3>
      </div>
      <p className="app-help mt-2">연봉과 분할 기준에 따른 추정치예요. 명세서 수치는 반영하지 않았어요.</p>
      <div className="mt-3 space-y-2 text-xs">
        <ReportRow label="월 고정 기본임금" value={formatWon(res.payslipFixedBase)} bold />
        <ReportRow
          label="산출된 통상시급 (1.0배)"
          value={`${res.derivedHourlyWage.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`}
          bold
          valueClass="text-emerald-400"
        />
        <ReportRow
          label="  · 시급 산출 방식"
          value="표준 월 209h 기준"
        />
        <ReportRow label="소득세 계산 기준" value={`${res.matchedWithholdingPercent}% (기본값)`} valueClass="text-sky-300" />
        <ReportRow
          label="고용보험 요율"
          value={`${(res.detectedEmploymentRate * 100).toFixed(2)}%`}
        />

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
        이 예상 설정으로 시작하기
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
