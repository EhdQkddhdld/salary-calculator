import { useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2 } from 'lucide-react';
import { calibrateFromContractAndPayslip } from '../domain/calculator';
import {
  formatKoreanWonReadable,
  formatWon,
  parseNumericInput,
} from '../domain/formatters';
import {
  type PayslipCalibrationInput,
  type PayslipCalibrationResult,
  type SalarySettings,
} from '../domain/models';

interface WizardViewProps {
  currentSettings: SalarySettings;
  onApplySettings: (settings: SalarySettings) => void;
}

export function WizardView({ currentSettings, onApplySettings }: WizardViewProps) {
  // 0. 근로계약서
  const [annualSalary, setAnnualSalary] = useState(
    currentSettings.annualSalary > 0 ? String(currentSettings.annualSalary) : '',
  );
  const [annualDivisor, setAnnualDivisor] = useState(currentSettings.annualDivisor);
  const [useCustomDivisor, setUseCustomDivisor] = useState(
    ![12, 13, 14, 16].includes(currentSettings.annualDivisor),
  );
  const [customDivisorText, setCustomDivisorText] = useState(String(currentSettings.annualDivisor));

  // 1. 명세서 합계
  const [grossPay, setGrossPay] = useState('');
  const [totalDeduction, setTotalDeduction] = useState('');

  // 2. 지급 내역
  const [baseSalary, setBaseSalary] = useState(
    currentSettings.baseSalary > 0 ? String(currentSettings.baseSalary) : '',
  );
  const [preservation, setPreservation] = useState(
    currentSettings.preservationAllowance > 0 ? String(currentSettings.preservationAllowance) : '',
  );
  const [overtimePay, setOvertimePay] = useState('');

  // 3. 4종 연장 시간
  const [overtimeHours, setOvertimeHours] = useState('');
  const [nightHours, setNightHours] = useState('');
  const [holidayHours, setHolidayHours] = useState('');
  const [holidayOvertimeHours, setHolidayOvertimeHours] = useState('');

  // 4. 세금
  const [incomeTax, setIncomeTax] = useState('');
  const [localIncomeTax, setLocalIncomeTax] = useState('');
  const [dependentsCount, setDependentsCount] = useState(String(currentSettings.dependentsCount));
  const [childrenCount, setChildrenCount] = useState(String(currentSettings.children8to20Count));
  const [nonTaxable, setNonTaxable] = useState(
    currentSettings.nonTaxableMonthly > 0 ? String(currentSettings.nonTaxableMonthly) : '',
  );

  // 5. 4대보험 · 회비
  const [healthBase, setHealthBase] = useState(
    currentSettings.healthInsuranceBase > 0 ? String(currentSettings.healthInsuranceBase) : '',
  );
  const [healthLtc, setHealthLtc] = useState(
    currentSettings.healthInsuranceLongTerm > 0
      ? String(currentSettings.healthInsuranceLongTerm)
      : '',
  );
  const [nationalPension, setNationalPension] = useState(
    currentSettings.nationalPension > 0 ? String(currentSettings.nationalPension) : '',
  );
  const [employmentInsurance, setEmploymentInsurance] = useState('');
  const [unionFee, setUnionFee] = useState(
    currentSettings.unionFee > 0 ? String(currentSettings.unionFee) : '',
  );

  const [result, setResult] = useState<PayslipCalibrationResult | null>(null);

  const annualLong = Math.round(parseNumericInput(annualSalary));
  const effectiveDivisor = useCustomDivisor
    ? Math.min(24, Math.max(1, Math.trunc(parseNumericInput(customDivisorText)) || 12))
    : annualDivisor;

  const handleCalculate = () => {
    const input: PayslipCalibrationInput = {
      annualSalary: annualLong,
      annualDivisor: effectiveDivisor,
      grossPay: Math.round(parseNumericInput(grossPay)),
      totalDeduction: Math.round(parseNumericInput(totalDeduction)),
      baseSalary: Math.round(parseNumericInput(baseSalary)),
      preservationAllowance: Math.round(parseNumericInput(preservation)),
      overtimePay: Math.round(parseNumericInput(overtimePay)),
      overtimeHours: parseNumericInput(overtimeHours),
      nightHours: parseNumericInput(nightHours),
      holidayHours: parseNumericInput(holidayHours),
      holidayOvertimeHours: parseNumericInput(holidayOvertimeHours),
      incomeTax: Math.round(parseNumericInput(incomeTax)),
      localIncomeTax: Math.round(parseNumericInput(localIncomeTax)),
      dependentsCount: Math.min(11, Math.max(1, Math.trunc(parseNumericInput(dependentsCount)) || 1)),
      children8to20Count: Math.max(0, Math.trunc(parseNumericInput(childrenCount))),
      healthInsuranceBase: Math.round(parseNumericInput(healthBase)),
      healthInsuranceLongTerm: Math.round(parseNumericInput(healthLtc)),
      nationalPension: Math.round(parseNumericInput(nationalPension)),
      employmentInsurance: Math.round(parseNumericInput(employmentInsurance)),
      unionFee: Math.round(parseNumericInput(unionFee)),
      nonTaxableMonthly: Math.round(parseNumericInput(nonTaxable)),
    };
    setResult(calibrateFromContractAndPayslip(input, currentSettings));
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
        <h2 className="text-base font-bold text-white">계약서 · 직전 명세서 교차 산출 마법사</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          근로계약서 연봉과 직전 달 명세서 5개 블록을 입력하면 통상시급(1.0배) 역산, 2026 국세청
          간이세액표 구간 판정 및 보정 계수를 자동 산출합니다. 입력값은 기기 밖으로 전송되지
          않습니다.
        </p>
      </div>

      {/* 0. 근로계약서 */}
      <WizardCard
        title="0. 근로계약서 연봉"
        subtitle="계약서 연봉과 분할 기준(÷12 / ÷13 / ÷14 / ÷16 / 직접)을 선택해 주세요."
      >
        <NumberInput label="계약 연봉 (원)" value={annualSalary} onChange={setAnnualSalary} />
        {annualLong > 0 && (
          <div className="tabular-nums text-xs font-medium text-sky-300">
            {formatKoreanWonReadable(annualLong)} · ÷{effectiveDivisor} = 월{' '}
            {formatWon(Math.round(annualLong / effectiveDivisor))}
          </div>
        )}
        <div className="grid grid-cols-5 gap-1.5">
          {[12, 13, 14, 16].map((div) => (
            <button
              key={div}
              type="button"
              onClick={() => {
                setUseCustomDivisor(false);
                setAnnualDivisor(div);
              }}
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
            onClick={() => setUseCustomDivisor(true)}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              useCustomDivisor
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8'
            }`}
          >
            직접
          </button>
        </div>
        {useCustomDivisor && (
          <NumberInput
            label="직접 분할 수 (1~24)"
            value={customDivisorText}
            onChange={setCustomDivisorText}
          />
        )}
      </WizardCard>

      {/* 1. 명세서 합계 */}
      <WizardCard
        title="1. 직전 명세서 합계 (검산용)"
        subtitle="지급총액과 공제총액을 입력하면 오타 및 0원 오차 재현을 자동 검산합니다."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <NumberInput label="지급총액 (원)" value={grossPay} onChange={setGrossPay} />
          <NumberInput label="공제총액 (원)" value={totalDeduction} onChange={setTotalDeduction} />
        </div>
      </WizardCard>

      {/* 2. 지급 내역 */}
      <WizardCard
        title="2. 지급 내역"
        subtitle="명세서 지급란의 기준급 · 보전수당 · 연장수당 합계를 그대로 입력해 주세요."
      >
        <NumberInput label="기준급 (원)" value={baseSalary} onChange={setBaseSalary} />
        <NumberInput
          label="보전수당 (원, 없으면 비움)"
          value={preservation}
          onChange={setPreservation}
        />
        <NumberInput label="연장수당 합계 (원)" value={overtimePay} onChange={setOvertimePay} />
      </WizardCard>

      {/* 3. 연장 시간 4종 */}
      <WizardCard
        title="3. 4종 연장 시간 (통상시급 자동 역산)"
        subtitle="연장(1.5배)·야간(+0.5배)·휴일(1.5배)·휴일연장(2.0배) 시간(h)으로 통상시급 1.0배를 역산합니다."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <NumberInput label="연장 (1.5배, h)" value={overtimeHours} onChange={setOvertimeHours} decimal />
          <NumberInput label="야간 (+0.5배, h)" value={nightHours} onChange={setNightHours} decimal />
          <NumberInput label="휴일 (1.5배, h)" value={holidayHours} onChange={setHolidayHours} decimal />
          <NumberInput
            label="휴일연장 (2.0배, h)"
            value={holidayOvertimeHours}
            onChange={setHolidayOvertimeHours}
            decimal
          />
        </div>
      </WizardCard>

      {/* 4. 세금 */}
      <WizardCard
        title="4. 세금 (2026 국세청 간이세액표 자동 판정)"
        subtitle="직전 소득세를 입력하면 80% / 100% / 120% 원천징수 구간과 보정 계수를 자동 산출합니다."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <NumberInput label="소득세 (원)" value={incomeTax} onChange={setIncomeTax} />
          <NumberInput label="지방소득세 (원)" value={localIncomeTax} onChange={setLocalIncomeTax} />
          <NumberInput
            label="부양가족 (본인포함)"
            value={dependentsCount}
            onChange={setDependentsCount}
          />
          <NumberInput label="8~20세 자녀 수" value={childrenCount} onChange={setChildrenCount} />
        </div>
        <NumberInput
          label="월 비과세액 (식대 등, 없으면 0)"
          value={nonTaxable}
          onChange={setNonTaxable}
        />
      </WizardCard>

      {/* 5. 4대보험 · 회비 */}
      <WizardCard
        title="5. 4대보험 · 회비"
        subtitle="건강보험·장기요양·국민연금·회비는 고정 공제로, 고용보험료는 요율(0.9%) 검증에 사용됩니다."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <NumberInput label="건강보험료 (원)" value={healthBase} onChange={setHealthBase} />
          <NumberInput label="노인장기 건보 (원)" value={healthLtc} onChange={setHealthLtc} />
          <NumberInput label="국민연금 (원)" value={nationalPension} onChange={setNationalPension} />
          <NumberInput
            label="고용보험료 (원)"
            value={employmentInsurance}
            onChange={setEmploymentInsurance}
          />
        </div>
        <NumberInput label="회비 / 기타 고정공제 (원)" value={unionFee} onChange={setUnionFee} />
      </WizardCard>

      <button
        id="btn-wizard-calculate"
        type="button"
        onClick={handleCalculate}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.99]"
      >
        <Calculator className="h-4 w-4" />
        <span>자동 산출 · 검산하기</span>
      </button>

      {/* 검산 결과 리포트 */}
      {result && (
        <CalibrationReport
          res={result}
          onApply={() => onApplySettings(result.derivedSettings)}
        />
      )}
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
        <h3
          className={`text-sm font-bold ${exactMatch ? 'text-emerald-300' : 'text-amber-300'}`}
        >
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

function NumberInput({
  label,
  value,
  onChange,
  decimal = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  decimal?: boolean;
}) {
  return (
    <div>
      <label className="block text-[11px] font-medium text-slate-400">{label}</label>
      <input
        type="number"
        step={decimal ? 'any' : '1'}
        inputMode={decimal ? 'decimal' : 'numeric'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
      />
    </div>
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
