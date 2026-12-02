import { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  RotateCcw,
  Smartphone,
  Upload,
} from 'lucide-react';
import { type AppStateSnapshot, type SalarySettings } from '../domain/models';
import {
  isAndroidBridgeAvailable,
  parseStateJson,
  serializeStateJson,
} from '../storage/stateStore';
import { ConfirmModal, DecimalInput, MoneyInput, ToggleSwitch } from './FormControls';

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

  const [pasteJson, setPasteJson] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const bridgeActive = isAndroidBridgeAvailable();

  const patch = (partial: Partial<SalarySettings>) => {
    onUpdateSettings({
      ...s,
      ...partial,
    });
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

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/20 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-500/40">
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 급여 산출 탭 안내 (설정과 계산 기능 명확히 분리) */}
      <button
        type="button"
        onClick={onOpenWizard}
        className="flex w-full items-center justify-between gap-3 rounded-2xl bg-[#111827] px-4 py-3.5 text-left ring-1 ring-white/8 transition hover:bg-slate-800/80"
      >
        <div>
          <div className="text-xs font-bold text-emerald-400">연봉 · 명세서 급여 산출</div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            연봉 간편 세팅, 5블록 명세서 검산, 통상시급 역산은 급여산출 탭에서 설정해요.
          </div>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {/* 1. 정산 · 근무 · 조출 스냅 · 야간 규칙 */}
      <SectionCard title="정산 · 근무 · 야간 규칙">
        <DecimalInput
          label="정산 기간 시작일 (매월 1~28일)"
          value={s.periodStartDay}
          onChange={(v) => patch({ periodStartDay: Math.min(28, Math.max(1, Math.trunc(v) || 16)) })}
          integerOnly
          suffix="일"
          compact
        />

        <ToggleSwitch
          label="조출 자동 스냅"
          description="07:31~08:30 출근 시 08:30 정규 인정, 이전은 30분 단위 올림"
          checked={s.enableClockInSnap}
          onChange={(next) => patch({ enableClockInSnap: next })}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <DecimalInput
            label="정규 시작 시"
            value={s.regularStartHour}
            onChange={(v) => patch({ regularStartHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
            integerOnly
            suffix="시"
            compact
          />
          <DecimalInput
            label="정규 시작 분"
            value={s.regularStartMinute}
            onChange={(v) =>
              patch({ regularStartMinute: Math.min(59, Math.max(0, Math.trunc(v))) })
            }
            integerOnly
            suffix="분"
            compact
          />
          <DecimalInput
            label="야간 시작 시"
            value={s.nightStartHour}
            onChange={(v) => patch({ nightStartHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
            integerOnly
            suffix="시"
            compact
          />
          <DecimalInput
            label="야간 종료 시"
            value={s.nightEndHour}
            onChange={(v) => patch({ nightEndHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
            integerOnly
            suffix="시"
            compact
          />
          <DecimalInput
            label="일 정규 시간"
            value={s.regularHoursPerDay}
            onChange={(v) => patch({ regularHoursPerDay: Math.max(1, v || 8) })}
            suffix="h"
            compact
            maxDecimals={1}
          />
          <DecimalInput
            label="기본 휴게 시간"
            value={s.defaultBreakMinutes}
            onChange={(v) => patch({ defaultBreakMinutes: Math.max(0, Math.trunc(v)) })}
            integerOnly
            suffix="분"
            compact
          />
        </div>
      </SectionCard>

      {/* 2. 수당 가산 배율 4종 */}
      <SectionCard title="수당 가산 배율">
        <div className="grid grid-cols-2 gap-2.5">
          <DecimalInput
            label="평일 연장 · 조출"
            value={s.overtimeMultiplier}
            onChange={(v) => patch({ overtimeMultiplier: Math.max(1, v || 1.5) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
          <DecimalInput
            label="휴일 근무 (8h 이내)"
            value={s.holidayMultiplier}
            onChange={(v) => patch({ holidayMultiplier: Math.max(1, v || 1.5) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
          <DecimalInput
            label="휴일 연장 (8h 초과)"
            value={s.holidayOvertimeMultiplier}
            onChange={(v) => patch({ holidayOvertimeMultiplier: Math.max(1, v || 2.0) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
          <DecimalInput
            label="야간 가산 (중첩)"
            value={s.nightAddMultiplier}
            onChange={(v) => patch({ nightAddMultiplier: Math.max(0, v) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
        </div>
      </SectionCard>

      {/* 3. 세금 · 4대보험 계산 방식 */}
      <SectionCard title="세금 · 4대보험 방식">
        <ToggleSwitch
          label="2026 국세청 간이세액표 사용"
          description="해제 시 아래 고정 소득세율(%)로 계산"
          checked={s.useSimplifiedTaxTable}
          onChange={(next) => patch({ useSimplifiedTaxTable: next })}
        />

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
              <DecimalInput
                label="부양가족"
                value={s.dependentsCount}
                onChange={(v) =>
                  patch({ dependentsCount: Math.min(11, Math.max(1, Math.trunc(v) || 1)) })
                }
                integerOnly
                suffix="명"
                compact
              />
              <DecimalInput
                label="8~20세 자녀"
                value={s.children8to20Count}
                onChange={(v) => patch({ children8to20Count: Math.max(0, Math.trunc(v)) })}
                integerOnly
                suffix="명"
                compact
              />
              <DecimalInput
                label="보정 계수"
                value={s.taxCalibrationFactor}
                onChange={(v) =>
                  patch({ taxCalibrationFactor: Math.min(1.5, Math.max(0.5, v || 1.0)) })
                }
                compact
                maxDecimals={4}
              />
            </div>

            {Math.abs(s.taxCalibrationFactor - 1.0) >= 0.001 && (
              <div className="flex items-center justify-between rounded-xl bg-[#0b1120] px-3 py-2 text-[11px]">
                <span className="text-sky-300 tabular-nums">
                  명세서 세금 보정 배율 적용 중 (×{s.taxCalibrationFactor.toFixed(4)})
                </span>
                <button
                  type="button"
                  onClick={() => patch({ taxCalibrationFactor: 1.0 })}
                  className="font-bold text-slate-300 underline"
                >
                  1.0 복원
                </button>
              </div>
            )}
          </>
        ) : (
          <DecimalInput
            label="수동 소득세율 (예: 6.19)"
            value={Number((s.incomeTaxRate * 100).toFixed(4))}
            onChange={(pct) => patch({ incomeTaxRate: Math.min(0.5, Math.max(0, pct / 100)) })}
            suffix="%"
            compact
            maxDecimals={4}
          />
        )}

        <ToggleSwitch
          label="4대보험 자동 산출"
          description="해제 시 직전 명세서 고정 공제액 사용"
          checked={s.useAutoInsurance}
          onChange={(next) => patch({ useAutoInsurance: next })}
        />

        {!s.useAutoInsurance && (
          <div className="grid grid-cols-3 gap-2">
            <MoneyInput
              label="건강보험"
              value={s.healthInsuranceBase}
              onChange={(v) => patch({ healthInsuranceBase: v })}
              showReadable={false}
              compact
            />
            <MoneyInput
              label="장기요양"
              value={s.healthInsuranceLongTerm}
              onChange={(v) => patch({ healthInsuranceLongTerm: v })}
              showReadable={false}
              compact
            />
            <MoneyInput
              label="국민연금"
              value={s.nationalPension}
              onChange={(v) => patch({ nationalPension: v })}
              showReadable={false}
              compact
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <DecimalInput
            label="고용보험 요율"
            value={Number((s.employmentInsuranceRate * 100).toFixed(3))}
            onChange={(pct) =>
              patch({ employmentInsuranceRate: Math.min(0.1, Math.max(0, pct / 100)) })
            }
            suffix="%"
            compact
            maxDecimals={3}
          />
          <MoneyInput
            label="회비 · 고정공제 (원)"
            value={s.unionFee}
            onChange={(v) => patch({ unionFee: v })}
            showReadable={false}
            compact
          />
        </div>
      </SectionCard>

      {/* 4. 데이터 백업 · 복원 */}
      <SectionCard title="데이터 백업 · 복원">
        <p className="text-[11px] leading-relaxed text-slate-400">
          v1.3.0 앱과 호환되는 <code className="text-slate-300">schemaVersion: 2</code> JSON으로
          아이폰·PC·안드로이드 간 자유롭게 백업하고 복원합니다.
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
          onClick={() => setShowResetConfirm(true)}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-500/10 py-2.5 text-xs font-bold text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/20"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>전체 데이터 0원 초기화</span>
        </button>
      </SectionCard>

      {/* 앱 환경 정보 푸터 */}
      <div className="flex items-center justify-between px-1 pb-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-1.5">
          <Smartphone className="h-3.5 w-3.5" />
          <span>{bridgeActive ? 'Android 4×2 위젯 동기화 활성' : '웹 PWA 로컬 전용 모드'}</span>
        </div>
        <span>v2.0.2</span>
      </div>

      {showResetConfirm && (
        <ConfirmModal
          title="전체 데이터를 초기화할까요?"
          message="모든 급여 설정, 근무 기록, 기간 상여 내역이 0원으로 초기화됩니다. 필요하면 먼저 JSON 백업을 저장해 주세요."
          confirmLabel="전체 초기화"
          danger
          onCancel={() => setShowResetConfirm(false)}
          onConfirm={() => {
            onResetAll();
            setShowResetConfirm(false);
            notify('모든 로컬 데이터를 0원으로 초기화했습니다.');
          }}
        />
      )}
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
