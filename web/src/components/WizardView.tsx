import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, Sparkles } from 'lucide-react';
import {
  calibrateFromContractAndPayslip,
  deriveFromAnnualSalary,
  reverseCalculateHourlyWage,
} from '../domain/calculator';
import { formatKoreanWonReadable, formatWon } from '../domain/formatters';
import {
  type PayslipCalibrationInput,
  type PayslipCalibrationResult,
  type SalarySettings,
  getFixedBaseTotal,
} from '../domain/models';
import { DecimalInput, MoneyInput } from './FormControls';

type WizardMode = 'payslip' | 'annual' | 'direct';

interface WizardViewProps {
  currentSettings: SalarySettings;
  onApplySettings: (settings: SalarySettings, stayOnTab?: boolean) => void;
}

const WIZARD_DRAFT_KEY = 'salary_calculator_wizard_draft_v1';

interface WizardDraft {
  annualSalary: number;
  annualDivisor: number;
  grossPay: number;
  totalDeduction: number;
  baseSalary: number;
  preservation: number;
  overtimePay: number;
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
    baseSalary: s.baseSalary,
    preservation: s.preservationAllowance,
    overtimePay: 0,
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

export function WizardView({ currentSettings, onApplySettings }: WizardViewProps) {
  const [mode, setMode] = useState<WizardMode>('payslip');
  const reportRef = useRef<HTMLDivElement>(null);

  const [initialDraft] = useState<WizardDraft>(() => loadWizardDraft(currentSettings));

  // ── 공통 / 연봉 상태 ──
  const [annualSalary, setAnnualSalary] = useState(initialDraft.annualSalary);
  const [annualDivisor, setAnnualDivisor] = useState(initialDraft.annualDivisor);
  const [useCustomDivisor, setUseCustomDivisor] = useState(
    ![12, 13, 14, 16].includes(initialDraft.annualDivisor),
  );
  const [customDivisor, setCustomDivisor] = useState(initialDraft.annualDivisor);

  // ── 1~5블록 명세서 상태 (로컬 자동 임시저장) ──
  const [grossPay, setGrossPay] = useState(initialDraft.grossPay);
  const [totalDeduction, setTotalDeduction] = useState(initialDraft.totalDeduction);
  const [baseSalary, setBaseSalary] = useState(initialDraft.baseSalary);
  const [preservation, setPreservation] = useState(initialDraft.preservation);
  const [overtimePay, setOvertimePay] = useState(initialDraft.overtimePay);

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

  const [result, setResult] = useState<PayslipCalibrationResult | null>(null);

  // ── 직접 입력 · 역산 상태 ──
  const [directBase, setDirectBase] = useState(currentSettings.baseSalary);
  const [directPreservation, setDirectPreservation] = useState(
    currentSettings.preservationAllowance,
  );
  const [directHourly, setDirectHourly] = useState(currentSettings.hourlyWage);
  const [directNonTaxable, setDirectNonTaxable] = useState(currentSettings.nonTaxableMonthly);
  const [revPay, setRevPay] = useState(0);
  const [revHours, setRevHours] = useState(0);

  const effectiveDivisor = useCustomDivisor
    ? Math.min(24, Math.max(1, Math.trunc(customDivisor) || 12))
    : annualDivisor;

  const currentFixedTotal = getFixedBaseTotal(currentSettings);
  const annualDerived = deriveFromAnnualSalary(annualSalary, effectiveDivisor, nonTaxable);
  const reversedHourly = reverseCalculateHourlyWage(
    revPay,
    revHours,
    currentSettings.overtimeMultiplier,
  );

  const saveDraft = (draft: WizardDraft) => {
    try {
      window.localStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage quota
    }
  };

  useEffect(() => {
    saveDraft({
      annualSalary,
      annualDivisor: effectiveDivisor,
      grossPay,
      totalDeduction,
      baseSalary,
      preservation,
      overtimePay,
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
    baseSalary,
    preservation,
    overtimePay,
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

  const handleCalculatePayslip = () => {
    saveDraft({
      annualSalary,
      annualDivisor: effectiveDivisor,
      grossPay,
      totalDeduction,
      baseSalary,
      preservation,
      overtimePay,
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
    const input: PayslipCalibrationInput = {
      annualSalary,
      annualDivisor: effectiveDivisor,
      grossPay,
      totalDeduction,
      baseSalary,
      preservationAllowance: preservation,
      overtimePay,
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
    setResult(calibrateFromContractAndPayslip(input, currentSettings));
    window.setTimeout(() => {
      reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleApplyAnnualQuick = () => {
    if (annualSalary <= 0) return;
    const next: SalarySettings = {
      ...currentSettings,
      isConfigured: true,
      annualSalary,
      annualDivisor: effectiveDivisor,
      baseSalary: annualDerived.monthlyBase,
      preservationAllowance: 0,
      hourlyWage: annualDerived.hourlyWage,
      nonTaxableMonthly: nonTaxable,
      useSimplifiedTaxTable: true,
      taxCalibrationFactor: 1.0,
      useAutoInsurance: true,
    };
    onApplySettings(next);
  };

  const handleApplyDirect = () => {
    const next: SalarySettings = {
      ...currentSettings,
      isConfigured: directBase + directPreservation > 0 || directHourly > 0,
      baseSalary: directBase,
      preservationAllowance: directPreservation,
      hourlyWage: directHourly,
      nonTaxableMonthly: directNonTaxable,
    };
    onApplySettings(next);
  };

  return (
    <div className="space-y-4">
      {/* 현재 적용 중인 급여 요약 */}
      <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-slate-400">현재 적용 중인 내 급여 프로필</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <span className="tabular-nums text-base font-extrabold text-white">
                월 고정 {formatWon(currentFixedTotal)}
              </span>
              <span className="tabular-nums text-xs font-semibold text-emerald-400">
                시급{' '}
                {currentSettings.hourlyWage.toLocaleString('ko-KR', {
                  minimumFractionDigits: currentSettings.hourlyWage % 1 === 0 ? 0 : 2,
                  maximumFractionDigits: 2,
                })}
                원
              </span>
            </div>
          </div>
          <Sparkles className="h-5 w-5 shrink-0 text-emerald-400" />
        </div>

        {/* 3단 모드 스위처: 명세서 5블록 / 연봉 간편 / 직접·역산 */}
        <div className="mt-3.5 grid grid-cols-3 gap-1 rounded-xl bg-[#0b1120] p-1 ring-1 ring-white/6">
          {(
            [
              ['payslip', '명세서 5블록'],
              ['annual', '연봉 간편'],
              ['direct', '직접 · 역산'],
            ] as [WizardMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              id={`tab-wizard-${key}`}
              type="button"
              onClick={() => setMode(key)}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                mode === key
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* ────────────────── 모드 1: 계약서 + 명세서 5블록 교차 산출 (추천) ────────────────── */}
      {mode === 'payslip' && (
        <div className="space-y-3.5">
          <WizardCard
            title="0. 근로계약서 연봉"
            subtitle="계약 연봉과 분할 기준(÷12 / ÷13 / ÷14 / ÷16 / 직접)을 선택해 주세요."
          >
            <MoneyInput label="계약 연봉 (원)" value={annualSalary} onChange={setAnnualSalary} />
            {annualSalary > 0 && (
              <div className="tabular-nums text-xs font-medium text-sky-300">
                {formatKoreanWonReadable(annualSalary)} · ÷{effectiveDivisor} = 월{' '}
                {formatWon(Math.round(annualSalary / effectiveDivisor))}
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
                suffix="개월"
              />
            )}
          </WizardCard>

          <WizardCard
            title="1. 직전 명세서 합계 (검산용)"
            subtitle="지급총액과 공제총액을 입력하면 오타 및 0원 오차 재현을 자동 검산합니다."
          >
            <div className="grid grid-cols-2 gap-2.5">
              <MoneyInput label="지급총액 (원)" value={grossPay} onChange={setGrossPay} />
              <MoneyInput label="공제총액 (원)" value={totalDeduction} onChange={setTotalDeduction} />
            </div>
          </WizardCard>

          <WizardCard
            title="2. 지급 내역"
            subtitle="명세서 지급란의 기준급 · 보전수당 · 연장수당 합계를 그대로 입력해 주세요."
          >
            <MoneyInput label="기준급 (원)" value={baseSalary} onChange={setBaseSalary} />
            <MoneyInput
              label="보전수당 (원, 없으면 비움)"
              value={preservation}
              onChange={setPreservation}
            />
            <MoneyInput label="연장수당 합계 (원)" value={overtimePay} onChange={setOvertimePay} />
          </WizardCard>

          <WizardCard
            title="3. 4종 연장 시간 (통상시급 자동 역산)"
            subtitle="연장(1.5배)·야간(+0.5배)·휴일(1.5배)·휴일연장(2.0배) 시간(h)으로 통상시급 1.0배를 역산합니다."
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
            title="4. 세금 (2026 국세청 간이세액표 자동 판정)"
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
            title="5. 4대보험 · 회비"
            subtitle="건강보험·장기요양·국민연금·회비는 고정 공제로, 고용보험료는 요율(0.9%) 검증에 사용됩니다."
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
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.99]"
          >
            <Calculator className="h-4 w-4" />
            <span>자동 산출 · 검산하기</span>
          </button>

          <div ref={reportRef}>
            {result && (
              <CalibrationReport
                res={result}
                onApply={() => onApplySettings(result.derivedSettings)}
              />
            )}
          </div>
        </div>
      )}

      {/* ────────────────── 모드 2: 연봉 간편 세팅 ────────────────── */}
      {mode === 'annual' && (
        <div className="space-y-3.5">
          <WizardCard
            title="기본연봉 간편 세팅"
            subtitle="명세서 없이 연봉과 분할 기준만으로 월 기본급과 표준 통상시급(월 209h 기준)을 빠르게 설정합니다."
          >
            <MoneyInput label="기본연봉 (원)" value={annualSalary} onChange={setAnnualSalary} />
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
                suffix="개월"
              />
            )}
            <MoneyInput
              label="월 비과세액 (식대 등, 선택)"
              value={nonTaxable}
              onChange={setNonTaxable}
            />

            {annualSalary > 0 && (
              <div className="rounded-xl bg-[#0b1120] p-3.5 ring-1 ring-sky-500/30 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">월 기본급 (÷{effectiveDivisor})</span>
                  <span className="tabular-nums font-bold text-white">
                    {formatWon(annualDerived.monthlyBase)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">표준 통상시급 (209h 기준)</span>
                  <span className="tabular-nums font-bold text-emerald-400">
                    {annualDerived.hourlyWage.toLocaleString('ko-KR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    원
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 pt-1">
                  2026 국세청 간이세액표 및 4대보험 자동 산출이 함께 활성화됩니다.
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={annualSalary <= 0}
              onClick={handleApplyAnnualQuick}
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
            >
              이 연봉으로 급여 프로필 저장
            </button>
          </WizardCard>
        </div>
      )}

      {/* ────────────────── 모드 3: 직접 입력 · 시급 역산 ────────────────── */}
      {mode === 'direct' && (
        <div className="space-y-3.5">
          <WizardCard
            title="월 고정급 · 통상시급 직접 조정"
            subtitle="기준급, 보전수당, 통상시급(1.0배), 비과세액을 원하는 값으로 직접 맞춥니다."
          >
            <MoneyInput label="기준급 (월 기본급, 원)" value={directBase} onChange={setDirectBase} />
            <MoneyInput
              label="보전수당 / 기타 고정수당 (원)"
              value={directPreservation}
              onChange={setDirectPreservation}
            />
            <DecimalInput
              label="통상시급 1.0배 (원)"
              value={directHourly}
              onChange={setDirectHourly}
              suffix="원"
              maxDecimals={2}
            />
            <MoneyInput
              label="월 비과세액 (식대 등, 원)"
              value={directNonTaxable}
              onChange={setDirectNonTaxable}
            />

            <button
              type="button"
              onClick={handleApplyDirect}
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              직접 입력값 저장하기
            </button>
          </WizardCard>

          <WizardCard
            title="통상시급(1.0배) 빠른 역산 도우미"
            subtitle={`명세서 연장수당 ÷ 연장시간 ÷ ${currentSettings.overtimeMultiplier}배로 1.0배 시급을 바로 역산합니다.`}
          >
            <div className="grid grid-cols-2 gap-2.5">
              <MoneyInput
                label="명세서 연장수당 (원)"
                value={revPay}
                onChange={setRevPay}
                showReadable={false}
              />
              <DecimalInput
                label="명세서 연장시간"
                value={revHours}
                onChange={setRevHours}
                suffix="h"
              />
            </div>

            {reversedHourly > 0 && (
              <button
                type="button"
                onClick={() => setDirectHourly(reversedHourly)}
                className="w-full rounded-xl bg-sky-500/20 py-2.5 text-xs font-bold text-sky-300 ring-1 ring-sky-400/40 hover:bg-sky-500/30"
              >
                역산 시급{' '}
                {reversedHourly.toLocaleString('ko-KR', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                원 위 입력칸에 적용
              </button>
            )}
          </WizardCard>
        </div>
      )}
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
          className={`rounded-lg py-2 text-xs font-bold transition ${
            !useCustomDivisor && annualDivisor === div
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
              : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8'
          }`}
        >
          ÷{div}
        </button>
      ))}
      <button
        type="button"
        onClick={onSelectCustom}
        className={`rounded-lg py-2 text-xs font-bold transition ${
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

function CalibrationReport({
  res,
  onApply,
}: {
  res: PayslipCalibrationResult;
  onApply: () => void;
}) {
  const exactMatch = Math.abs(res.simulatedNetPayDiff) <= 20;

  return (
    <section
      className={`rounded-2xl bg-[#0a1f24] p-4 ring-1 ${
        exactMatch ? 'ring-emerald-500/50' : 'ring-amber-400/50'
      }`}
    >
      <div className="flex items-center gap-2">
        {exactMatch ? (
          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
        ) : (
          <AlertTriangle className="h-5 w-5 text-amber-300" />
        )}
        <h3 className={`text-sm font-bold ${exactMatch ? 'text-emerald-300' : 'text-amber-300'}`}>
          {exactMatch ? '교차 검산 완료 (정밀 일치)' : '교차 산출 결과 (차이 확인 필요)'}
        </h3>
      </div>

      <div className="mt-3 space-y-2 text-xs">
        <ReportRow label="월 고정 기본임금" value={formatWon(res.payslipFixedBase)} bold />
        {res.contractMonthlyBase > 0 && (
          <ReportRow
            label="  · 계약서 교차 검증"
            value={
              Math.abs(res.contractVsPayslipDiff) < 100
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
          label="소득세 판정 (2026 간이세액표)"
          value={
            Math.abs(res.taxCalibrationFactor - 1.0) < 0.001
              ? `${res.matchedWithholdingPercent}% (정확 일치)`
              : `${res.matchedWithholdingPercent}% × 보정 ${res.taxCalibrationFactor.toFixed(4)}`
          }
          valueClass="text-sky-300"
        />
        <ReportRow
          label="고용보험 요율"
          value={`${(res.detectedEmploymentRate * 100).toFixed(2)}%`}
        />

        <div className="my-2 border-t border-emerald-900/60" />

        <ReportRow
          label="직전 명세서 재현 실수령"
          value={formatWon(res.simulatedLastMonthNetPay)}
          bold
        />
        {res.payslipActualNetPay > 0 && (
          <ReportRow
            label="  · 명세서 실제 대비 오차"
            value={
              res.simulatedNetPayDiff === 0
                ? '오차 0원'
                : `${res.simulatedNetPayDiff > 0 ? '+' : '-'}${formatWon(Math.abs(res.simulatedNetPayDiff))}`
            }
            valueClass={exactMatch ? 'text-emerald-400' : 'text-amber-300'}
          />
        )}

        <div className="my-2 border-t border-emerald-900/60" />

        <ReportRow
          label="예상 · 잔업 0시간 월 실수령"
          value={formatWon(res.zeroOvertimeNetPay)}
          bold
          valueClass="text-sky-300"
        />
        <ReportRow
          label="예상 · 명절(+0.5개월) 상여 달"
          value={formatWon(res.halfMonthBonusNetPay)}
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

      <button
        id="btn-wizard-apply"
        type="button"
        onClick={onApply}
        className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
      >
        이 급여 프로필로 저장하기
      </button>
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
        <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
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
    <div className="flex items-center justify-between gap-2">
      <span className={bold ? 'font-bold text-white' : 'text-slate-400'}>{label}</span>
      <span className={`tabular-nums ${bold ? 'font-bold' : 'font-medium'} ${valueClass}`}>
        {value}
      </span>
    </div>
  );
}
