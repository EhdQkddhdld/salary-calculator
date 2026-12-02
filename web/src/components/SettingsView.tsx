import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Check,
  Copy,
  Crosshair,
  Download,
  MapPin,
  MapPinOff,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import { computeClockOutOptions } from '../domain/calculator';
import { formatTime } from '../domain/formatters';
import { type AppStateSnapshot, type SalarySettings } from '../domain/models';
import {
  type LocationBridgeStatus,
  type LocationMode,
  isAndroidBridgeAvailable,
  isLocationBridgeSupported,
  loadLocationStatus,
  parseStateJson,
  saveLocationConfigToBridge,
  serializeStateJson,
  subscribeLocationStatusUpdates,
} from '../storage/stateStore';
import { ConfirmModal, DecimalInput, MoneyInput, ToggleSwitch } from './FormControls';

interface SettingsViewProps {
  state: AppStateSnapshot;
  onUpdateSettings: (next: SalarySettings) => void;
  onImportState: (next: AppStateSnapshot) => void;
  onResetAll: () => void;
  onOpenWizard: () => void;
}

const CLOCK_IN_UNITS = [10, 15, 30, 60] as const;
const CLOCK_OUT_UNITS = [10, 15, 30] as const;
const CLOCK_OUT_RANGES = [30, 45, 60, 90] as const;
const RADIUS_PRESETS = [100, 150, 200, 300, 500] as const;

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
  const [locStatus, setLocStatus] = useState<LocationBridgeStatus | null>(() =>
    loadLocationStatus(),
  );
  const [locNotice, setLocNotice] = useState<string | null>(null);

  const bridgeActive = isAndroidBridgeAvailable();
  const locationSupported = isLocationBridgeSupported();

  const notify = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  useEffect(() => {
    if (!locationSupported) return;
    const initial = loadLocationStatus();
    if (initial) setLocStatus(initial);
    return subscribeLocationStatusUpdates((nextStatus) => {
      setLocStatus(nextStatus);
      if (nextStatus.message) {
        setLocNotice(nextStatus.message);
      }
    });
  }, [locationSupported]);

  const patch = (partial: Partial<SalarySettings>) => {
    const next = {
      ...s,
      ...partial,
    };
    onUpdateSettings(next);

    if (
      locationSupported &&
      (partial.clockInUnitMinutes !== undefined || partial.clockOutUnitMinutes !== undefined)
    ) {
      saveLocationConfigToBridge({
        clockInUnitMinutes: next.clockInUnitMinutes,
        clockOutUnitMinutes: next.clockOutUnitMinutes,
      });
      setLocStatus((prev) =>
        prev
          ? {
              ...prev,
              clockInUnitMinutes: next.clockInUnitMinutes,
              clockOutUnitMinutes: next.clockOutUnitMinutes,
            }
          : prev,
      );
    }
  };

  const patchLocation = (
    partial: Partial<
      Pick<
        LocationBridgeStatus,
        | 'enabled'
        | 'mode'
        | 'radiusMeters'
        | 'clockInUnitMinutes'
        | 'clockOutUnitMinutes'
        | 'notifyOnAutoClockIn'
        | 'notifyOnExit'
        | 'skipLunchExit'
      >
    >,
  ) => {
    if (!locationSupported) return;
    setLocStatus((prev) => (prev ? { ...prev, ...partial } : prev));
    saveLocationConfigToBridge(partial);
  };

  const clockOutPreview = useMemo(() => {
    const sampleRef = new Date(2026, 11, 2, 20, 19, 0, 0).getTime();
    const { primarySlots } = computeClockOutOptions(
      sampleRef,
      s.clockOutUnitMinutes,
      s.clockOutRangeMinutes,
      0,
    );
    return primarySlots.map((ms) => formatTime(ms)).join(' · ');
  }, [s.clockOutUnitMinutes, s.clockOutRangeMinutes]);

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

      {/* 1. 위치 연동 자동 출퇴근 (Android 앱 전용 · iOS/웹 비활성화 안내) */}
      <SectionCard title="위치 연동 자동 출퇴근">
        {!locationSupported ? (
          <div
            id="location-disabled-notice"
            className="rounded-xl bg-[#0b1120] p-3.5 ring-1 ring-white/8"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                <MapPinOff className="h-4 w-4 text-slate-400" />
                <span>자동 출퇴근 비활성화</span>
              </div>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                Android 앱 전용
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
              아이폰(iOS) 및 일반 웹 브라우저에서는 백그라운드 위치 연동이 제한되어 자동 출퇴근이
              비활성화됩니다. 아래 <strong className="text-slate-200">수동 퇴근 질문 창</strong>과
              시간 단위 설정은 모든 기기에서 동일하게 사용할 수 있어요.
            </p>
          </div>
        ) : locStatus ? (
          <div id="location-settings-panel" className="space-y-3">
            <ToggleSwitch
              label="위치 연동 출퇴근 사용"
              description="회사 반경 도착/이탈 감지 (기본 꺼짐 · 원할 때만 켜세요)"
              checked={locStatus.enabled}
              onChange={(next) => {
                if (next && !locStatus.hasWorkplace) {
                  setLocNotice('먼저 회사에서 [현재 위치로 회사 등록]을 눌러 주세요.');
                }
                patchLocation({ enabled: next });
              }}
            />

            {locNotice && (
              <div className="rounded-xl bg-sky-500/15 px-3 py-2 text-[11px] font-medium text-sky-200 ring-1 ring-sky-400/30">
                {locNotice}
              </div>
            )}

            {/* 권한 상태 배지 + 요청 버튼 */}
            <div className="rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/8">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  <PermBadge label="정밀 위치" ok={locStatus.fineGranted} />
                  <PermBadge label="항상 허용" ok={locStatus.backgroundGranted} />
                  <PermBadge label="알림" ok={locStatus.notificationGranted} />
                </div>
                <button
                  id="btn-req-location-perms"
                  type="button"
                  onClick={() => window.SalaryNativeBridge?.requestLocationPermissions?.()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-bold text-sky-300 ring-1 ring-sky-400/40 hover:bg-sky-500/30"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>권한 허용</span>
                </button>
              </div>
              {(!locStatus.fineGranted ||
                !locStatus.backgroundGranted ||
                !locStatus.notificationGranted) && (
                <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
                  백그라운드 감지를 위해 위치 권한을 <strong className="text-slate-200">항상 허용</strong>
                  으로 설정해 주세요.
                </p>
              )}
            </div>

            {/* 회사 위치 등록 & 감지 반경 */}
            <div className="space-y-2.5 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/8">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <MapPin
                    className={`h-4 w-4 ${
                      locStatus.hasWorkplace ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  />
                  <div>
                    <div className="font-bold text-slate-100">
                      {locStatus.hasWorkplace
                        ? `회사 위치 등록됨 · 반경 ${locStatus.radiusMeters}m`
                        : '회사 위치 미등록'}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      좌표는 기기 내부에만 저장되며 외부로 전송되지 않아요.
                    </div>
                  </div>
                </div>
              </div>

              <button
                id="btn-capture-workplace"
                type="button"
                onClick={() => window.SalaryNativeBridge?.captureCurrentLocationAsWorkplace?.()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 py-2.5 text-xs font-bold text-emerald-300 ring-1 ring-emerald-400/50 transition hover:bg-emerald-500/30"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>
                  {locStatus.hasWorkplace ? '현재 위치로 회사 재등록' : '현재 위치로 회사 등록'}
                </span>
              </button>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                  감지 반경 (50~1000m)
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {RADIUS_PRESETS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => patchLocation({ radiusMeters: r })}
                      className={`rounded-lg py-1.5 text-[11px] font-bold tabular-nums transition ${
                        locStatus.radiusMeters === r
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                          : 'bg-[#111827] text-slate-400 ring-1 ring-white/8'
                      }`}
                    >
                      {r}m
                    </button>
                  ))}
                </div>
                <div className="mt-2">
                  <DecimalInput
                    label="직접 반경 입력"
                    value={locStatus.radiusMeters}
                    onChange={(v) =>
                      patchLocation({ radiusMeters: Math.min(1000, Math.max(50, Math.trunc(v) || 200)) })
                    }
                    integerOnly
                    suffix="m"
                    compact
                  />
                </div>
              </div>
            </div>

            {/* 동작 모드 2종 선택 */}
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-slate-400">출퇴근 동작 방식</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    [
                      'AUTO_IN_PROMPT_OUT',
                      '출근 자동 + 퇴근 질문',
                      `도착 시 ${s.clockInUnitMinutes}분 단위 자동 출근 · 이탈 시 ${s.clockOutUnitMinutes}분 2선택 알림`,
                    ],
                    [
                      'PROMPT_BOTH',
                      '도착 · 이탈 모두 질문',
                      '도착/이탈 모두 알림 버튼을 눌러 직접 확정',
                    ],
                  ] as [LocationMode, string, string][]
                ).map(([modeKey, title, desc]) => {
                  const active = locStatus.mode === modeKey;
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      onClick={() => patchLocation({ mode: modeKey })}
                      className={`rounded-xl p-2.5 text-left transition ${
                        active
                          ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/60'
                          : 'bg-[#0b1120] text-slate-300 ring-1 ring-white/8'
                      }`}
                    >
                      <div className="text-xs font-bold">{title}</div>
                      <div className="mt-1 text-[10px] leading-snug text-slate-400">{desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 알림 세부 옵션 */}
            <div className="space-y-2 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/8">
              <ToggleSwitch
                label="자동 출근 완료 알림"
                description="자동 출근 직후 인정 시각 알림 + 원터치 출근 취소 버튼"
                checked={locStatus.notifyOnAutoClockIn}
                onChange={(next) => patchLocation({ notifyOnAutoClockIn: next })}
              />
              <ToggleSwitch
                label="위치 이탈 시 퇴근 질문 알림"
                description={`자동 퇴근하지 않고 ${s.clockOutUnitMinutes}분 단위 2개 시각 버튼 제시`}
                checked={locStatus.notifyOnExit}
                onChange={(next) => patchLocation({ notifyOnExit: next })}
              />
              <ToggleSwitch
                label="점심시간(11:30~13:30) 이탈 무시"
                description="외부 식사 중 퇴근 알림이 울리지 않도록 방지"
                checked={locStatus.skipLunchExit}
                onChange={(next) => patchLocation({ skipLunchExit: next })}
              />
            </div>

            <button
              id="btn-test-exit-notif"
              type="button"
              onClick={() => {
                const ok = window.SalaryNativeBridge?.sendTestExitNotification?.();
                if (ok) {
                  notify('상단 알림창에 퇴근 시각 선택 테스트 알림을 보냈습니다.');
                }
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-100 transition hover:bg-slate-700"
            >
              <Bell className="h-3.5 w-3.5 text-amber-300" />
              <span>퇴근 선택 알림 테스트</span>
            </button>
          </div>
        ) : null}
      </SectionCard>

      {/* 2. 정산 · 근무 · 출퇴근 단위 · 야간 규칙 */}
      <SectionCard title="정산 · 근무 · 출퇴근 단위">
        <DecimalInput
          label="정산 기간 시작일 (매월 1~28일)"
          value={s.periodStartDay}
          onChange={(v) => patch({ periodStartDay: Math.min(28, Math.max(1, Math.trunc(v) || 16)) })}
          integerOnly
          suffix="일"
          compact
        />

        <ToggleSwitch
          label="조출 · 출근 자동 스냅"
          description={`07:31~08:30은 08:30 정규 인정, 이전은 ${s.clockInUnitMinutes}분 단위 올림`}
          checked={s.enableClockInSnap}
          onChange={(next) => patch({ enableClockInSnap: next })}
        />

        {/* 출근 체크 단위 + 수동/자동 퇴근 질문 단위 & 범위 */}
        <div className="space-y-3 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/8">
          <div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-200">출근 체크 단위</span>
              <span className="tabular-nums text-[10px] text-slate-400">
                예: 07:01~07:{String(Math.min(59, s.clockInUnitMinutes)).padStart(2, '0')} →{' '}
                {s.clockInUnitMinutes === 60
                  ? '08:00'
                  : `07:${String(s.clockInUnitMinutes).padStart(2, '0')}`}
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {CLOCK_IN_UNITS.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => patch({ clockInUnitMinutes: u })}
                  className={`rounded-lg py-1.5 text-xs font-bold tabular-nums transition ${
                    s.clockInUnitMinutes === u
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/60'
                      : 'bg-[#111827] text-slate-400 ring-1 ring-white/8'
                  }`}
                >
                  {u}분
                </button>
              ))}
            </div>
          </div>

          <ToggleSwitch
            label="수동 퇴근 시 시각 질문 창"
            description="퇴근 버튼을 눌러도 바로 저장하지 않고 설정 범위만큼 선택 후 확장"
            checked={s.promptOnManualClockOut}
            onChange={(next) => patch({ promptOnManualClockOut: next })}
          />

          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-slate-200">퇴근 선택 단위</div>
            <div className="grid grid-cols-3 gap-1.5">
              {CLOCK_OUT_UNITS.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() =>
                    patch({
                      clockOutUnitMinutes: u,
                      clockOutRangeMinutes: Math.max(s.clockOutRangeMinutes, u * 2),
                    })
                  }
                  className={`rounded-lg py-1.5 text-xs font-bold tabular-nums transition ${
                    s.clockOutUnitMinutes === u
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                      : 'bg-[#111827] text-slate-400 ring-1 ring-white/8'
                  }`}
                >
                  {u}분
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-slate-200">
              퇴근 기본 질문 범위
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {CLOCK_OUT_RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => patch({ clockOutRangeMinutes: Math.max(r, s.clockOutUnitMinutes * 2) })}
                  className={`rounded-lg py-1.5 text-xs font-bold tabular-nums transition ${
                    s.clockOutRangeMinutes === r
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                      : 'bg-[#111827] text-slate-400 ring-1 ring-white/8'
                  }`}
                >
                  {r}분
                </button>
              ))}
            </div>
            <div className="mt-2 rounded-lg bg-[#111827] px-2.5 py-1.5 tabular-nums text-[10px] text-slate-300">
              예시 (20:19 퇴근): <strong className="text-rose-300">{clockOutPreview}</strong> 기본
              제시 → 확장 시 더 이전·직접 입력
            </div>
          </div>
        </div>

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

      {/* 앱 환경 정보 & 비영리 저작권 푸터 */}
      <div className="space-y-1 px-1 pb-2 text-[11px] text-slate-500">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Smartphone className="h-3.5 w-3.5" />
            <span>{bridgeActive ? 'Android 위젯 · 위치 연동 지원' : '웹 PWA 로컬 전용 모드'}</span>
          </div>
          <span>v2.1.1</span>
        </div>
        <div className="text-[10px] text-slate-600">
          © 2026 EhdQkddhdld · 비영리 개인 사용 전용 (상업적 이용 금지)
        </div>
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

function PermBadge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
        ok
          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
          : 'bg-slate-800 text-slate-400 ring-1 ring-white/8'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-slate-500'}`} />
      {label}
    </span>
  );
}

