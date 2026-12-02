import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  RotateCcw,
  Smartphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import { reverseCalculateHourlyWage } from '../domain/calculator';
import { parseNumericInput } from '../domain/formatters';
import { type AppStateSnapshot, type SalarySettings } from '../domain/models';
import {
  isAndroidBridgeAvailable,
  parseStateJson,
  serializeStateJson,
} from '../storage/stateStore';

interface SettingsViewProps {
  state: AppStateSnapshot;
  onUpdateSettings: (next: SalarySettings) => void;
  onImportState: (next: AppStateSnapshot) => void;
  onResetAll: () => void;
  onOpenWizard: () => void;
}

export function SettingsView({
  state,
  onUpdateSettings,
  onImportState,
  onResetAll,
  onOpenWizard,
}: SettingsViewProps) {
  const s = state.settings;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [revPay, setRevPay] = useState('');
  const [revHours, setRevHours] = useState('');
  const [pasteJson, setPasteJson] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const bridgeActive = isAndroidBridgeAvailable();

  const patch = (partial: Partial<SalarySettings>) => {
    const merged: SalarySettings = {
      ...s,
      ...partial,
      isConfigured:
        partial.isConfigured !== undefined
          ? partial.isConfigured
          : s.isConfigured ||
            (partial.baseSalary ?? s.baseSalary) +
              (partial.preservationAllowance ?? s.preservationAllowance) >
              0 ||
            (partial.hourlyWage ?? s.hourlyWage) > 0,
    };
    onUpdateSettings(merged);
  };

  const notify = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const handleExportDownload = () => {
    const json = serializeStateJson(state, true);
    const filename = `salary_backup_${new Date().toISOString().slice(0, 10)}.json`;

    if (bridgeActive && window.SalaryNativeBridge?.shareBackupJson) {
      const ok = window.SalaryNativeBridge.shareBackupJson(json, filename);
      if (ok) {
        notify('안드로이드 공유/저장 시트를 열었습니다.');
        return;
      }
    }

    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('JSON 백업 파일을 저장했습니다.');
  };

  const handleCopyBackup = async () => {
    const json = serializeStateJson(state, true);
    try {
      await navigator.clipboard.writeText(json);
      notify('백업 JSON을 클립보드에 복사했습니다.');
    } catch {
      notify('클립보드 복사에 실패했습니다. 파일 내보내기를 이용해 주세요.');
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseStateJson(text);
      if (!parsed) {
        notify('올바른 v1.3.0 / v2 백업 JSON 파일이 아닙니다.');
        return;
      }
      onImportState(parsed);
      notify('백업 데이터를 복원했습니다.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePasteImport = () => {
    const parsed = parseStateJson(pasteJson);
    if (!parsed) {
      notify('유효한 JSON 형식이 아닙니다.');
      return;
    }
    onImportState(parsed);
    setPasteJson('');
    setShowPasteBox(false);
    notify('붙여넣은 백업 JSON을 복원했습니다.');
  };

  const reversedHourly = reverseCalculateHourlyWage(
    parseNumericInput(revPay),
    parseNumericInput(revHours),
    s.overtimeMultiplier,
  );

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/20 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-500/40">
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 실행 모드 상태 + 마법사 바로가기 */}
      <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
            <Smartphone className="h-4 w-4 text-sky-400" />
            <span>
              {bridgeActive
                ? 'Android 위젯 브리지 연결됨 (실시간 동기화)'
                : '웹 PWA 로컬 저장 모드 (기기 전용)'}
            </span>
          </div>
          <span
            className={`h-2 w-2 rounded-full ${bridgeActive ? 'bg-emerald-400' : 'bg-sky-400'}`}
          />
        </div>

        <button
          type="button"
          onClick={onOpenWizard}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500/15 py-2.5 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/35 transition hover:bg-emerald-500/20"
        >
          <Sparkles className="h-4 w-4" />
          <span>계약서 · 명세서 5블록 자동 산출 마법사 열기</span>
        </button>
      </section>

      {/* 급여 기준 설정 */}
      <SectionCard title="급여 기준">
        <div className="grid grid-cols-2 gap-2.5">
          <SettingNum
            label="기준급 (원)"
            value={s.baseSalary}
            onChange={(v) => patch({ baseSalary: Math.round(v) })}
          />
          <SettingNum
            label="보전수당 (원)"
            value={s.preservationAllowance}
            onChange={(v) => patch({ preservationAllowance: Math.round(v) })}
          />
          <SettingNum
            label="통상시급 1.0배 (원)"
            value={s.hourlyWage}
            decimal
            onChange={(v) => patch({ hourlyWage: v })}
          />
          <SettingNum
            label="월 비과세액 (원)"
            value={s.nonTaxableMonthly}
            onChange={(v) => patch({ nonTaxableMonthly: Math.round(v) })}
          />
        </div>

        <SettingNum
          label="정산 기간 시작일 (매월 1~28일)"
          value={s.periodStartDay}
          onChange={(v) => patch({ periodStartDay: Math.min(28, Math.max(1, Math.round(v) || 16)) })}
        />

        {/* 간이 통상시급 역산기 */}
        <div className="rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/6">
          <div className="text-[11px] font-semibold text-sky-300">
            연장수당으로 통상시급(1.0배) 빠른 역산
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input
              type="number"
              inputMode="numeric"
              value={revPay}
              onChange={(e) => setRevPay(e.target.value)}
              placeholder="연장수당 (원)"
              className="rounded-lg bg-[#111827] px-2.5 py-2 text-xs tabular-nums text-white ring-1 ring-white/10"
            />
            <input
              type="number"
              step="any"
              inputMode="decimal"
              value={revHours}
              onChange={(e) => setRevHours(e.target.value)}
              placeholder="연장시간 (h)"
              className="rounded-lg bg-[#111827] px-2.5 py-2 text-xs tabular-nums text-white ring-1 ring-white/10"
            />
          </div>
          {reversedHourly > 0 && (
            <button
              type="button"
              onClick={() => {
                patch({ hourlyWage: reversedHourly });
                notify(`통상시급 ${reversedHourly.toLocaleString('ko-KR')}원 적용`);
              }}
              className="mt-2 w-full rounded-lg bg-sky-500/20 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30"
            >
              역산 시급 {reversedHourly.toLocaleString('ko-KR')}원 적용하기
            </button>
          )}
        </div>
      </SectionCard>

      {/* 근무 · 조출 스냅 · 야간 설정 */}
      <SectionCard title="근무 · 조출 스냅 · 야간 규칙">
        <label className="flex items-center justify-between rounded-xl bg-[#0b1120] px-3 py-2.5 text-xs text-slate-200">
          <span>조출 자동 스냅 (07:31~08:30 → 08:30 등)</span>
          <input
            type="checkbox"
            checked={s.enableClockInSnap}
            onChange={(e) => patch({ enableClockInSnap: e.target.checked })}
            className="h-4 w-4 accent-emerald-500"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <SettingNum
            label="정규 시작 시 (0~23)"
            value={s.regularStartHour}
            onChange={(v) => patch({ regularStartHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
          />
          <SettingNum
            label="정규 시작 분 (0~59)"
            value={s.regularStartMinute}
            onChange={(v) => patch({ regularStartMinute: Math.min(59, Math.max(0, Math.trunc(v))) })}
          />
          <SettingNum
            label="야간 시작 시 (기본 22)"
            value={s.nightStartHour}
            onChange={(v) => patch({ nightStartHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
          />
          <SettingNum
            label="야간 종료 시 (기본 6)"
            value={s.nightEndHour}
            onChange={(v) => patch({ nightEndHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
          />
          <SettingNum
            label="일 정규 시간 (h)"
            value={s.regularHoursPerDay}
            decimal
            onChange={(v) => patch({ regularHoursPerDay: Math.max(1, v || 8) })}
          />
          <SettingNum
            label="기본 휴게 시간 (분)"
            value={s.defaultBreakMinutes}
            onChange={(v) => patch({ defaultBreakMinutes: Math.max(0, Math.trunc(v)) })}
          />
        </div>
      </SectionCard>

      {/* 세금 · 4대보험 설정 */}
      <SectionCard title="세금 (2026 간이세액표) · 4대보험">
        <label className="flex items-center justify-between rounded-xl bg-[#0b1120] px-3 py-2.5 text-xs text-slate-200">
          <span>2026 국세청 근로소득 간이세액표 사용</span>
          <input
            type="checkbox"
            checked={s.useSimplifiedTaxTable}
            onChange={(e) => patch({ useSimplifiedTaxTable: e.target.checked })}
            className="h-4 w-4 accent-emerald-500"
          />
        </label>

        {s.useSimplifiedTaxTable ? (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {[80, 100, 120].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => patch({ taxWithholdingPercent: pct })}
                  className={`rounded-lg py-2 text-xs font-bold transition ${
                    s.taxWithholdingPercent === pct
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                      : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8'
                  }`}
                >
                  원천징수 {pct}%
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <SettingNum
                label="부양가족"
                value={s.dependentsCount}
                onChange={(v) =>
                  patch({ dependentsCount: Math.min(11, Math.max(1, Math.trunc(v) || 1)) })
                }
              />
              <SettingNum
                label="8~20세 자녀"
                value={s.children8to20Count}
                onChange={(v) => patch({ children8to20Count: Math.max(0, Math.trunc(v)) })}
              />
              <SettingNum
                label="보정 계수"
                value={s.taxCalibrationFactor}
                decimal
                onChange={(v) =>
                  patch({ taxCalibrationFactor: Math.min(1.5, Math.max(0.5, v || 1.0)) })
                }
              />
            </div>
          </>
        ) : (
          <SettingNum
            label="수동 소득세율 (예: 0.0619)"
            value={s.incomeTaxRate}
            decimal
            onChange={(v) => patch({ incomeTaxRate: Math.min(0.5, Math.max(0, v)) })}
          />
        )}

        <label className="flex items-center justify-between rounded-xl bg-[#0b1120] px-3 py-2.5 text-xs text-slate-200">
          <span>4대보험 자동 산출 (해제 시 명세서 고정값 사용)</span>
          <input
            type="checkbox"
            checked={s.useAutoInsurance}
            onChange={(e) => patch({ useAutoInsurance: e.target.checked })}
            className="h-4 w-4 accent-emerald-500"
          />
        </label>

        {!s.useAutoInsurance && (
          <div className="grid grid-cols-3 gap-2">
            <SettingNum
              label="건강보험"
              value={s.healthInsuranceBase}
              onChange={(v) => patch({ healthInsuranceBase: Math.round(v) })}
            />
            <SettingNum
              label="장기요양"
              value={s.healthInsuranceLongTerm}
              onChange={(v) => patch({ healthInsuranceLongTerm: Math.round(v) })}
            />
            <SettingNum
              label="국민연금"
              value={s.nationalPension}
              onChange={(v) => patch({ nationalPension: Math.round(v) })}
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <SettingNum
            label="고용보험 요율 (기본 0.009)"
            value={s.employmentInsuranceRate}
            decimal
            onChange={(v) => patch({ employmentInsuranceRate: Math.min(0.1, Math.max(0, v)) })}
          />
          <SettingNum
            label="회비 · 기타 고정공제 (원)"
            value={s.unionFee}
            onChange={(v) => patch({ unionFee: Math.round(v) })}
          />
        </div>
      </SectionCard>

      {/* JSON 백업 / 복원 */}
      <SectionCard title="데이터 백업 · 복원 (기기 로컬 전용)">
        <p className="text-[11px] leading-relaxed text-slate-400">
          v1.3.0 안드로이드 앱과 동일한 <code className="text-slate-300">schemaVersion: 2</code>{' '}
          JSON 형식으로 아이폰·PC·안드로이드 간 자유롭게 백업/복원할 수 있습니다.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            id="btn-export-json"
            type="button"
            onClick={handleExportDownload}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-100 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>JSON 내보내기</span>
          </button>
          <button
            id="btn-import-json"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-100 hover:bg-slate-700"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>파일 복원</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleFileImport}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopyBackup}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#0b1120] py-2 text-xs font-semibold text-slate-300 ring-1 ring-white/8 hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>JSON 복사</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#0b1120] py-2 text-xs font-semibold text-slate-300 ring-1 ring-white/8 hover:bg-slate-800"
          >
            <span>JSON 붙여넣기 복원</span>
          </button>
        </div>

        {showPasteBox && (
          <div className="space-y-2">
            <textarea
              rows={4}
              value={pasteJson}
              onChange={(e) => setPasteJson(e.target.value)}
              placeholder='{"schemaVersion": 2, "settings": ...}'
              className="w-full rounded-xl bg-[#0b1120] p-2.5 font-mono text-[11px] text-slate-200 ring-1 ring-white/10"
            />
            <button
              type="button"
              onClick={handlePasteImport}
              className="w-full rounded-xl bg-sky-500 py-2 text-xs font-bold text-slate-950"
            >
              붙여넣은 데이터 적용
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            if (window.confirm('모든 급여 설정, 근무 기록, 상여 내역을 0원으로 초기화할까요?')) {
              onResetAll();
              notify('모든 로컬 데이터를 초기화했습니다.');
            }
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-500/10 py-2.5 text-xs font-bold text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/20"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>전체 데이터 0원 초기화</span>
        </button>
      </SectionCard>
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
      <h2 className="text-sm font-bold text-slate-100">{title}</h2>
      {children}
    </section>
  );
}

function SettingNum({
  label,
  value,
  onChange,
  decimal = false,
}: {
  label: string;
  value: number;
  onChange: (val: number) => void;
  decimal?: boolean;
}) {
  return (
    <div>
      <label className="block text-[11px] text-slate-400">{label}</label>
      <input
        type="number"
        step={decimal ? 'any' : '1'}
        inputMode={decimal ? 'decimal' : 'numeric'}
        value={value === 0 ? '' : String(value)}
        placeholder="0"
        onChange={(e) => onChange(parseNumericInput(e.target.value))}
        className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2 text-xs tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
      />
    </div>
  );
}
