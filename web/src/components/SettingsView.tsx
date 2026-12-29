import { deriveFromAnnualSalary } from '../domain/calculator';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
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
import { formatDurationKorean, formatHours, formatTime } from '../domain/formatters';
import { getRecordedBreakSchedule, getRegularHoursPerDay, type AppStateSnapshot, type SalarySettings } from '../domain/models';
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
  supportsBreakBreakdown,
} from '../storage/stateStore';
import { ConfirmModal, DecimalInput, MoneyInput, ToggleSwitch } from './FormControls';
import { NotificationHistoryPanel } from './NotificationHistoryPanel';
import { UsageGuide } from './UsageGuide';
import { WEB_VERSION } from '../domain/patchNotes';

interface SettingsViewProps {
  state: AppStateSnapshot;
  onUpdateSettings: (next: SalarySettings) => void;
  onImportState: (next: AppStateSnapshot) => void;
  onResetAll: () => void;
  onOpenPatchNotes: () => void;
  onApplyBreakSchedule: (recordIds: ReadonlySet<string>, breakMinutes: number) => void;
}

const CLOCK_IN_UNITS = [10, 15, 30, 60] as const;
const CLOCK_OUT_UNITS = [10, 15, 30] as const;
const CLOCK_OUT_RANGES = [30, 45, 60, 90] as const;
const RADIUS_PRESETS = [100, 150, 200, 300, 500] as const;
const locationTimeFormat = new Intl.DateTimeFormat('ko-KR', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function SettingsView({
  state,
  onUpdateSettings,
  onImportState,
  onResetAll,
  onOpenPatchNotes,
  onApplyBreakSchedule,
}: SettingsViewProps) {
  const s = state.settings;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [pasteJson, setPasteJson] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [pendingImport, setPendingImport] = useState<AppStateSnapshot | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [locStatus, setLocStatus] = useState<LocationBridgeStatus | null>(() =>
    loadLocationStatus(),
  );
  const [locNotice, setLocNotice] = useState<string | null>(null);
  const [notificationRevision, setNotificationRevision] = useState(0);
  const [breakBreakdownSupported] = useState(supportsBreakBreakdown);
  const [showApplyBreakSchedule, setShowApplyBreakSchedule] = useState(false);
  const breakSchedule = s.defaultBreakMinutes;
  const recordsWithDifferentBreaks = useMemo(
    () => state.records.filter(
      (record) => record.breakMinutes !== breakSchedule || getRecordedBreakSchedule(record) !== breakSchedule,
    ),
    [state.records, breakSchedule],
  );

  const bridgeActive = isAndroidBridgeAvailable();
  const locationSupported = isLocationBridgeSupported();
  const workplaceCheckSupported =
    typeof window !== 'undefined' && typeof window.SalaryNativeBridge?.checkWorkplaceDistance === 'function';
  const lunchBreakMinutes = s.defaultBreakMinutes - s.morningBreakMinutes - s.afternoonBreakMinutes;

  const notifyTimerRef = useRef<number | null>(null);
  const notify = (msg: string) => {
    setFeedback(msg);
    if (notifyTimerRef.current !== null) window.clearTimeout(notifyTimerRef.current);
    notifyTimerRef.current = window.setTimeout(() => {
      notifyTimerRef.current = null;
      setFeedback(null);
    }, 2600);
  };
  useEffect(() => () => {
    if (notifyTimerRef.current !== null) window.clearTimeout(notifyTimerRef.current);
  }, []);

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

  const patchBreaks = (lunch: number, morning: number, afternoon: number) => {
    const lunchMinutes = Math.max(0, Math.trunc(lunch));
    const morningBreakMinutes = Math.max(0, Math.trunc(morning));
    const afternoonBreakMinutes = Math.max(0, Math.trunc(afternoon));
    patch({
      defaultBreakMinutes: lunchMinutes + morningBreakMinutes + afternoonBreakMinutes,
      morningBreakMinutes,
      afternoonBreakMinutes,
    });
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
        | 'skipWeekendAndHoliday'
        | 'ongoingWorkNotification'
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
    notify('백업 파일을 저장했습니다.');
  };

  const handleCopyBackup = async () => {
    const json = serializeStateJson(state, true);
    try {
      await navigator.clipboard.writeText(json);
      notify('백업 데이터를 클립보드에 복사했습니다.');
    } catch {
      notify('클립보드 복사에 실패했습니다. 파일 저장을 이용해 주세요.');
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseStateJson(text, { validateBackup: true });
      if (!parsed) {
        notify('올바른 백업 파일이 아닙니다.');
        return;
      }
      setPendingImport(parsed);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePasteImport = () => {
    const parsed = parseStateJson(pasteJson, { validateBackup: true });
    if (!parsed) {
      notify('유효한 백업 텍스트 형식이 아닙니다.');
      return;
    }
    setPendingImport(parsed);
  };

  const periodEndPreview = s.periodStartDay === 1 ? '말일' : `다음달 ${s.periodStartDay - 1}일`;

  return (
    <div className="settings-view space-y-6">
      <h1 className="ds-title">설정</h1>
      <UsageGuide locationSupported={locationSupported} />
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl bg-[var(--surface)] px-3.5 py-2.5 text-sm font-semibold text-[var(--accent)]">
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 0. 글자 · 포인트 색상 (전체 탭 + 상시알림 연동) */}
      <SectionCard
        id="settings-accent-color"
        title="글자 · 포인트 색상"
        description="전체 탭과 상시알림의 강조색·보조 글자색(평일 정규·출근 취소·라벨·누적액)을 바꿔요."
      >
        <p className="mb-2 text-xs font-semibold text-slate-300">포인트 색상</p>
        <div className="grid grid-cols-3 gap-2">
          {([
            ['#34d399', '에메랄드'],
            ['#38bdf8', '아이스블루'],
            ['#fbbf24', '골드'],
            ['#a78bfa', '라벤더'],
            ['#fb7185', '코랄핑크'],
            ['#f3f4f6', '화이트'],
          ] as const).map(([hex, label]) => {
            const active = (s.accentColor ?? '#34d399').toLowerCase() === hex;
            return (
              <button
                key={hex}
                type="button"
                aria-pressed={active}
                onClick={() => patch({ accentColor: hex })}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold ring-1 transition ${
                  active
                    ? 'bg-white/10 text-white ring-white/50'
                    : 'bg-[var(--surface)] text-slate-300 ring-white/10'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-white/30"
                  style={{ backgroundColor: hex }}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-2.5 flex items-center justify-between rounded-xl bg-[var(--surface)] px-3 py-2 ring-1 ring-white/10">
          <label htmlFor="custom-accent-color" className="text-xs font-medium text-slate-300">
            포인트 직접 선택 ({(s.accentColor ?? '#34d399').toUpperCase()})
          </label>
          <input
            id="custom-accent-color"
            type="color"
            value={s.accentColor ?? '#34d399'}
            onChange={(e) => patch({ accentColor: e.target.value.toLowerCase() })}
            className="h-8 w-12 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </div>

        <div id="settings-secondary-color" className="mt-4 border-t border-white/10 pt-3.5">
          <p className="mb-2 text-xs font-semibold text-slate-300">보조 글자 색상 (평일 정규 · 출근 취소 · 라벨)</p>
          <div className="grid grid-cols-3 gap-2">
            {([
              ['#a3a9b5', '기본 회색'],
              ['#d1d5db', '실버'],
              ['#f3f4f6', '화이트'],
              ['#93c5fd', '소프트블루'],
              ['#fde68a', '웜크림'],
              ['#c4b5fd', '연보라'],
            ] as const).map(([hex, label]) => {
              const active = (s.secondaryTextColor ?? '#a3a9b5').toLowerCase() === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-pressed={active}
                  onClick={() => patch({ secondaryTextColor: hex })}
                  className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold ring-1 transition ${
                    active
                      ? 'bg-white/10 text-white ring-white/50'
                      : 'bg-[var(--surface)] text-slate-300 ring-white/10'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-white/30"
                    style={{ backgroundColor: hex }}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-2.5 flex items-center justify-between rounded-xl bg-[var(--surface)] px-3 py-2 ring-1 ring-white/10">
            <label htmlFor="custom-secondary-color" className="text-xs font-medium text-slate-300">
              보조 글자 직접 선택 ({(s.secondaryTextColor ?? '#a3a9b5').toUpperCase()})
            </label>
            <input
              id="custom-secondary-color"
              type="color"
              value={s.secondaryTextColor ?? '#a3a9b5'}
              onChange={(e) => patch({ secondaryTextColor: e.target.value.toLowerCase() })}
              className="h-8 w-12 cursor-pointer rounded border-0 bg-transparent p-0"
            />
          </div>
        </div>
      </SectionCard>

      {/* 1. 자동 출퇴근 (회사 위치 연동) */}
      <SectionCard
        id="settings-location"
        title="자동 출퇴근"
        description="회사에 도착하거나 나갈 때 위치를 감지해 출퇴근을 기록하거나 알림으로 물어봐요."
      >
        {!locationSupported ? (
          <div
            id="location-disabled-notice"
            className="rounded-xl bg-[var(--surface)] p-3.5 ring-1 ring-white/8"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                <MapPinOff className="h-4 w-4 text-slate-400" />
                <span>자동 출퇴근 비활성화</span>
              </div>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-caption font-semibold text-slate-400">
                Android 앱 전용
              </span>
            </div>
            <p className="app-help mt-2">
              아이폰(iOS) 및 웹 브라우저에서는 백그라운드 위치 감지가 제한되어 자동 출퇴근이 꺼져
              있어요. 아래 <strong className="text-slate-200">수동 퇴근 시간 물어보기</strong>는
              모든 기기에서 사용할 수 있어요.
            </p>
          </div>
        ) : locStatus ? (
          <div id="location-settings-panel" className="space-y-3">
            <div className="rounded-xl bg-sky-500/10 p-3 ring-1 ring-sky-400/25">
              <p className="text-sm font-bold text-sky-200">
                {locStatus.enabled && locStatus.hasWorkplace && locStatus.fineGranted && locStatus.backgroundGranted && locStatus.notificationGranted
                  ? '자동 출퇴근 켜짐'
                  : '처음이라면 아래 순서대로'}
              </p>
              <p className="app-help mt-1">권한을 허용하고, 회사에 있을 때 위치를 등록하세요. 동작 방식을 고른 뒤 켜면 돼요.</p>
            </div>

            {locNotice && (
              <div role="status" className="rounded-xl bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-200 ring-1 ring-sky-400/30">
                {locNotice}
              </div>
            )}

            <div className="space-y-2 rounded-xl bg-[var(--surface)] p-3 ring-1 ring-white/8">
              <h3 className="text-sm font-bold text-slate-100">1. 권한 허용</h3>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-caption font-bold">
                  <PermBadge label="정밀 위치" ok={locStatus.fineGranted} />
                  <PermBadge label="항상 허용" ok={locStatus.backgroundGranted} />
                  <PermBadge label="알림" ok={locStatus.notificationGranted} />
                </div>
                <button
                  id="btn-req-location-perms"
                  type="button"
                  onClick={() => window.SalaryNativeBridge?.requestLocationPermissions?.()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-xs font-bold text-sky-300 ring-1 ring-sky-400/40 hover:bg-sky-500/30"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>권한 허용</span>
                </button>
              </div>
              {(!locStatus.fineGranted ||
                !locStatus.backgroundGranted ||
                !locStatus.notificationGranted) && (
                <p className="app-help mt-2">
                  화면이 꺼져 있어도 감지하려면 정밀 위치를 켜고 위치 접근을 <strong className="text-slate-200">항상 허용</strong>으로 바꿔 주세요. 출퇴근 질문을 받으려면 알림도 허용하세요.
                </p>
              )}
            </div>

            {/* 회사 위치 등록 & 감지 반경 */}
            <div className="space-y-2.5 rounded-xl bg-[var(--surface)] p-3 ring-1 ring-white/8">
              <h3 className="text-sm font-bold text-slate-100">2. 회사 위치 등록</h3>
              <div className="flex items-start gap-2 text-xs">
                <MapPin
                  className={`h-4 w-4 shrink-0 ${
                    locStatus.hasWorkplace ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <div>
                  <div className="font-bold text-slate-100">
                    {locStatus.hasWorkplace
                      ? `회사 위치 등록됨 · 감지 범위 ${locStatus.radiusMeters}m`
                      : '회사 위치가 아직 등록되지 않았어요'}
                  </div>
                  <div className="app-help mt-1">
                    회사에서 아래 버튼을 누르면 현재 위치가 등록돼요.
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

              <details className="rounded-lg bg-[var(--bg)] px-3 py-2 text-xs text-slate-300">
                <summary className="cursor-pointer font-semibold">감지 범위 조정 · {locStatus.radiusMeters}m</summary>
                <p className="app-help my-2">회사로 인식할 반경이에요. 필요한 경우에만 바꿔 주세요 (50~1000m).</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {RADIUS_PRESETS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => patchLocation({ radiusMeters: r })}
                      className={`rounded-lg py-1.5 text-xs font-bold tabular-nums transition ${
                        locStatus.radiusMeters === r
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                          : 'bg-[var(--bg)] text-slate-400 ring-1 ring-white/8'
                      }`}
                    >
                      {r}m
                    </button>
                  ))}
                </div>
                <div className="mt-2">
                  <DecimalInput
                    label="직접 거리 입력"
                    value={locStatus.radiusMeters}
                    onChange={(v) =>
                      patchLocation({
                        radiusMeters: Math.min(1000, Math.max(50, Math.trunc(v) || 200)),
                      })
                    }
                    integerOnly
                    suffix="m"
                    compact
                  />
                </div>
              </details>
              {locStatus.hasWorkplace && (
                <details className="rounded-lg bg-[var(--bg)] px-3 py-2 text-xs text-slate-300">
                  <summary className="cursor-pointer font-semibold">등록된 회사 위치 확인</summary>
                  <p className="mt-2 tabular-nums">
                    위도 {locStatus.latitude.toFixed(6)} · 경도 {locStatus.longitude.toFixed(6)}
                  </p>
                  {workplaceCheckSupported && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setLocStatus({
                            ...locStatus,
                            workplaceCheckMessage: '현재 위치를 확인하는 중이에요…',
                          });
                          window.SalaryNativeBridge?.checkWorkplaceDistance?.();
                        }}
                        className="mt-3 rounded-lg bg-sky-500/20 px-3 py-2 font-semibold text-sky-300"
                      >
                        현재 위치에서 거리 확인
                      </button>
                      <p role="status" className="mt-2 text-xs text-slate-300">
                        {locStatus.workplaceCheckMessage}
                      </p>
                    </>
                  )}
                </details>
              )}
            </div>

            {/* 동작 모드 2종 선택 */}
            <div>
              <h3 className="mb-1.5 text-sm font-bold text-slate-100">3. 동작 방식 선택</h3>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                {(
                  [
                    [
                      'AUTO_IN_PROMPT_OUT',
                      '출근 자동 + 퇴근 질문',
                      `도착하면 ${s.clockInUnitMinutes}분 단위로 자동 출근. 퇴근 시각은 두 옵션 중 직접 선택해요.`,
                    ],
                    [
                      'PROMPT_BOTH',
                      '출근 · 퇴근 모두 물어보기',
                      '도착하거나 나갈 때 알림 버튼을 눌러 출퇴근을 직접 확인해요.',
                    ],
                  ] as [LocationMode, string, string][]
                ).map(([modeKey, title, desc]) => {
                  const active = locStatus.mode === modeKey;
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patchLocation({ mode: modeKey })}
                      className={`location-mode-card rounded-xl p-2.5 text-left transition ${
                        active
                          ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/60'
                          : 'bg-[var(--surface)] text-slate-300 ring-1 ring-white/8'
                      }`}
                    >
                      <span className="location-mode-title text-xs font-bold">{title}</span>
                      <span className="app-help">{desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <ToggleSwitch
              label="자동 출퇴근 켜기"
              description="위 설정을 끝낸 뒤 켜 주세요. 회사 위치는 이 기기에만 저장돼요."
              checked={locStatus.enabled}
              onChange={(next) => {
                if (next && !locStatus.hasWorkplace) {
                  setLocNotice('먼저 회사에서 [현재 위치로 회사 등록]을 눌러 주세요.');
                }
                patchLocation({ enabled: next });
              }}
            />

            <div className="rounded-xl bg-[var(--surface)] ring-1 ring-white/8">
              <ToggleSwitch
                inList
                label="근무 중 상시표시 알림창"
                description="출근 중일 때 상단 알림창·잠금화면에 오늘 급여·초당 단가·타이머·이번 달 누적을 띄워요"
                checked={locStatus.ongoingWorkNotification}
                onChange={(next) => {
                  if (next && !locStatus.notificationGranted) {
                    window.SalaryNativeBridge?.requestLocationPermissions?.();
                    notify('알림 권한을 허용하면 근무 중 상시표시 알림창이 나타나요.');
                  }
                  patchLocation({ ongoingWorkNotification: next });
                }}
              />
              {locStatus.ongoingWorkNotification && locStatus.batteryOptimizationIgnored === false && (
                <div className="border-t border-white/8 px-3 py-2.5 text-xs">
                  <p className="app-help text-amber-200/90">
                    자동 출근 뒤에도 고정알림 금액이 바로 올라가려면 배터리 사용량을{' '}
                    <strong className="text-amber-100">제한 없음</strong>으로 바꿔 주세요.
                  </p>
                  {typeof window.SalaryNativeBridge?.openBatteryOptimizationSettings === 'function' && (
                    <button
                      id="btn-open-battery-settings"
                      type="button"
                      onClick={() => window.SalaryNativeBridge?.openBatteryOptimizationSettings?.()}
                      className="mt-2 inline-flex min-h-9 items-center rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-bold text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/30"
                    >
                      배터리 설정 열기
                    </button>
                  )}
                </div>
              )}
              {locStatus.ongoingWorkNotification && locStatus.batteryOptimizationIgnored === true && (
                <div className="border-t border-white/8 px-3 py-2 text-caption font-semibold text-emerald-300">
                  배터리 제한 없음 적용됨 · 자동 출근 시에도 실시간 갱신
                </div>
              )}
            </div>

            {typeof window.SalaryNativeBridge?.saveAttendanceNotificationText === 'function' && (
              <AttendanceTextSettings notify={notify} />
            )}

            <button
              id="btn-test-exit-notif"
              type="button"
              onClick={() => {
                const ok = window.SalaryNativeBridge?.sendTestExitNotification?.();
                if (ok) {
                  setNotificationRevision((next) => next + 1);
                  notify('상단 알림창에 퇴근 시각 선택 테스트 알림을 보냈습니다.');
                }
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-100 transition hover:bg-slate-700"
            >
              <Bell className="h-3.5 w-3.5 text-amber-300" />
              <span>퇴근 선택 알림 미리 테스트하기</span>
            </button>

            <details className="group rounded-xl bg-[var(--surface)] ring-1 ring-white/8">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-100 marker:content-none [&::-webkit-details-marker]:hidden">
                <span className="app-wrap">알림 · 점심시간 세부 설정</span>
                <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </summary>
              <div className="divide-y divide-white/8 border-t border-white/8">
                <ToggleSwitch
                  inList
                  label="자동 출근 알림 받기"
                  description="자동 출근될 때 알려주고, 잘못 눌렸으면 바로 취소할 수 있어요"
                  checked={locStatus.notifyOnAutoClockIn}
                  onChange={(next) => patchLocation({ notifyOnAutoClockIn: next })}
                />
                <ToggleSwitch
                  inList
                  label="회사 벗어날 때 퇴근 시간 물어보기"
                  description={`자동 퇴근 대신 ${s.clockOutUnitMinutes}분 간격 시간 2개 + 직접 선택 알림을 띄워요`}
                  checked={locStatus.notifyOnExit}
                  onChange={(next) => patchLocation({ notifyOnExit: next })}
                />
                <ToggleSwitch
                  inList
                  label="주말·공휴일 자동출근 안 함"
                  description="토·일요일과 2026~2028년 법정 공휴일에는 자동 출근 및 도착 알림을 건너뛰어요"
                  checked={locStatus.skipWeekendAndHoliday ?? true}
                  onChange={(next) => patchLocation({ skipWeekendAndHoliday: next })}
                />
                <ToggleSwitch
                  inList
                  label={`점심시간(${String(s.lunchStartHour ?? 12).padStart(2, '0')}:${String(s.lunchStartMinute ?? 0).padStart(2, '0')}~${String(s.lunchEndHour ?? 13).padStart(2, '0')}:${String(s.lunchEndMinute ?? 0).padStart(2, '0')} ±30분) 외출 무시`}
                  description="설정한 점심시간 전후 30분 외출 시 퇴근 알림이 울리지 않게 막아줘요"
                  checked={locStatus.skipLunchExit}
                  onChange={(next) => patchLocation({ skipLunchExit: next })}
                />
              </div>
            </details>

            {locStatus.geofenceRegistrationAt !== undefined && (
              <details className="rounded-xl bg-[var(--surface)] p-3 text-xs text-slate-300 ring-1 ring-white/8">
                <summary className="cursor-pointer font-semibold text-slate-100">위치 감지 기록</summary>
                <dl className="mt-2 space-y-2">
                  <div>
                    <dt className="font-semibold">마지막 등록 결과</dt>
                    <dd>
                      {locStatus.geofenceRegistrationAt
                        ? `${locationTimeFormat.format(locStatus.geofenceRegistrationAt)} · ${locStatus.geofenceRegistrationMessage}`
                        : '기록 없음'}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">마지막 진입·이탈 신호</dt>
                    <dd>
                      {locStatus.geofenceTransitionAt && locStatus.geofenceTransition
                        ? `${locationTimeFormat.format(locStatus.geofenceTransitionAt)} · ${locStatus.geofenceTransition === 'enter' ? '진입' : '이탈'}`
                        : '기록 없음'}
                    </dd>
                  </div>
                  {!!locStatus.geofenceErrorAt && (
                    <div>
                      <dt className="font-semibold">마지막 감지 오류</dt>
                      <dd>
                        {locationTimeFormat.format(locStatus.geofenceErrorAt)} · Android 오류 {locStatus.geofenceErrorCode}
                      </dd>
                    </div>
                  )}
                </dl>
              </details>
            )}
          </div>
        ) : (
          <p className="app-help">회사 위치 설정을 불러오지 못했어요. 앱을 닫았다가 다시 열어 주세요.</p>
        )}
      </SectionCard>

      <SectionCard
        id="settings-notifications"
        title="출퇴근 알림 기록"
        description="이 앱이 보낸 알림과 시각을 다시 확인할 수 있어요. 기록은 기기에만 저장되고 급여 백업에 포함되지 않아요."
      >
        <NotificationHistoryPanel refreshToken={notificationRevision} />
      </SectionCard>

      {/* 2. 월급 정산일 · 출퇴근 시간 규칙 */}
      <SectionCard
        id="settings-worktime"
        title="정산일 · 출퇴근 시간"
        description="내 회사의 급여 정산 기간과 출퇴근 시간 기준을 맞춰 주세요."
      >
        <div>
          <DecimalInput
            label="매월 급여 집계 시작일 (1~28일)"
            value={s.periodStartDay}
            onChange={(v) =>
              patch({ periodStartDay: Math.min(28, Math.max(1, Math.trunc(v) || 16)) })
            }
            integerOnly
            suffix="일"
            compact
          />
          <p className="app-help mt-1">
            매월 {s.periodStartDay}일 ~ {periodEndPreview}까지 근무를 한 달로 묶어서 누적해요.
          </p>
        </div>

        <ToggleSwitch
          label="일찍 출근 시 시간 자동 올림"
          description={`정규 출근 전 일찍 오면 ${s.clockInUnitMinutes}분 단위로 맞춰 인정해요 (끄면 누른 시각 그대로)`}
          checked={s.enableClockInSnap}
          onChange={(next) => patch({ enableClockInSnap: next })}
        />

        {/* 출근 체크 단위 + 수동/자동 퇴근 질문 단위 & 범위 */}
        <div className="space-y-3 rounded-xl bg-[var(--surface)] p-3 ring-1 ring-white/8">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">출근 시간 올림 단위</span>
              <span className="tabular-nums text-caption text-slate-400">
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
                      : 'bg-[var(--bg)] text-slate-400 ring-1 ring-white/8'
                  }`}
                >
                  {u}분
                </button>
              ))}
            </div>
          </div>

          <ToggleSwitch
            label="수동 퇴근 시 시간 물어보기"
            description="퇴근 버튼을 눌러도 바로 저장하지 않고 시간 후보를 먼저 물어봐요"
            checked={s.promptOnManualClockOut}
            onChange={(next) => patch({ promptOnManualClockOut: next })}
          />

          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-200">
              퇴근 후보 시간 간격
            </div>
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
                      : 'bg-[var(--bg)] text-slate-400 ring-1 ring-white/8'
                  }`}
                >
                  {u}분
                </button>
              ))}
            </div>
          </div>

          <div className={s.promptOnManualClockOut ? '' : 'opacity-45'}>
            <div className="mb-1.5 text-xs font-semibold text-slate-200">
              퇴근 질문에 기본으로 보여줄 범위
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {CLOCK_OUT_RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() =>
                    patch({ clockOutRangeMinutes: Math.max(r, s.clockOutUnitMinutes * 2) })
                  }
                  className={`rounded-lg py-1.5 text-xs font-bold tabular-nums transition ${
                    s.clockOutRangeMinutes === r
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                      : 'bg-[var(--bg)] text-slate-400 ring-1 ring-white/8'
                  }`}
                >
                  {r}분
                </button>
              ))}
            </div>
            <div className="mt-2 rounded-lg bg-[var(--bg)] px-2.5 py-1.5 tabular-nums text-caption text-slate-300">
              예시 (20:19 퇴근): <strong className="text-rose-300">{clockOutPreview}</strong> 먼저
              제시 → 펼치면 더 이전·직접 입력
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <DecimalInput
              label="보통 출근 시 (정규)"
              value={s.regularStartHour}
              onChange={(v) =>
                patch({ regularStartHour: Math.min(23, Math.max(0, Math.trunc(v))) })
              }
              integerOnly
              suffix="시"
              compact
            />
            <DecimalInput
              label="보통 출근 분 (정규)"
              value={s.regularStartMinute}
              onChange={(v) =>
                patch({ regularStartMinute: Math.min(59, Math.max(0, Math.trunc(v))) })
              }
              integerOnly
              suffix="분"
              compact
            />
            <DecimalInput
              label="하루 기본 근무 (휴게 60분 기준)"
              value={s.regularHoursPerDay}
              onChange={(v) => patch({ regularHoursPerDay: Math.max(1, v || 8) })}
              suffix="시간"
              compact
              maxDecimals={1}
            />
            <DecimalInput
              label="야간 수당 시작 시"
              value={s.nightStartHour}
              onChange={(v) => patch({ nightStartHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
              integerOnly
              suffix="시"
              compact
            />
            <DecimalInput
              label="야간 수당 종료 시"
              value={s.nightEndHour}
              onChange={(v) => patch({ nightEndHour: Math.min(23, Math.max(0, Math.trunc(v))) })}
              integerOnly
              suffix="시"
              compact
            />
          </div>
          <p className="text-xs text-slate-300">
            하루 기준 실근무 <strong className="tabular-nums text-sky-300">{formatHours(getRegularHoursPerDay(s))}</strong>
          </p>
          <section aria-labelledby="unpaid-break-settings-title" className="space-y-2.5 rounded-xl bg-[var(--surface)] p-3 ring-1 ring-white/8">
            <div className="flex items-center justify-between gap-2">
              <h4 id="unpaid-break-settings-title" className="text-xs font-semibold text-slate-200">무급 휴게시간</h4>
              <span className="text-xs font-bold tabular-nums text-sky-300">
                총 {s.defaultBreakMinutes}분
              </span>
            </div>
            {breakBreakdownSupported ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <DecimalInput
                    label="점심"
                    value={lunchBreakMinutes}
                    onChange={(v) => patchBreaks(v, s.morningBreakMinutes, s.afternoonBreakMinutes)}
                    integerOnly
                    suffix="분"
                    compact
                  />
                  <DecimalInput
                    label="오전"
                    value={s.morningBreakMinutes}
                    onChange={(v) => patchBreaks(lunchBreakMinutes, v, s.afternoonBreakMinutes)}
                    integerOnly
                    suffix="분"
                    compact
                  />
                  <DecimalInput
                    label="오후"
                    value={s.afternoonBreakMinutes}
                    onChange={(v) => patchBreaks(lunchBreakMinutes, s.morningBreakMinutes, v)}
                    integerOnly
                    suffix="분"
                    compact
                  />
                </div>
                <button
                  type="button"
                  onClick={() => patchBreaks(lunchBreakMinutes, 15, 15)}
                  className="min-h-10 w-full rounded-lg bg-sky-500/15 px-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
                >
                  오전·오후 15분씩 적용
                </button>
              </>
            ) : (
              <DecimalInput
                label="점심 · 휴게시간"
                value={s.defaultBreakMinutes}
                onChange={(v) => patchBreaks(v, 0, 0)}
                integerOnly
                suffix="분"
                compact
              />
            )}
            <ToggleSwitch
              label="점심시간 구간 직접 지정"
              description="켜면 지정한 점심시간 동안 실시간 시급과 타이머가 자동 정지돼요."
              checked={s.useBreakWindow ?? false}
              onChange={(v) => patch({ useBreakWindow: v })}
            />
            {s.useBreakWindow && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="lunch-start-time" className="block text-caption font-medium text-slate-400">점심 시작</label>
                  <input
                    id="lunch-start-time"
                    type="time"
                    value={`${String(s.lunchStartHour).padStart(2, '0')}:${String(s.lunchStartMinute).padStart(2, '0')}`}
                    onChange={(e) => {
                      const [h, m] = e.target.value.split(':').map(Number);
                      if (Number.isFinite(h) && Number.isFinite(m)) {
                        patch({ lunchStartHour: h, lunchStartMinute: m });
                      }
                    }}
                    className="mt-1 w-full rounded-xl bg-[var(--bg)] px-3 py-2 text-sm text-white ring-1 ring-white/10"
                  />
                </div>
                <div>
                  <label htmlFor="lunch-end-time" className="block text-caption font-medium text-slate-400">점심 종료</label>
                  <input
                    id="lunch-end-time"
                    type="time"
                    value={`${String(s.lunchEndHour).padStart(2, '0')}:${String(s.lunchEndMinute).padStart(2, '0')}`}
                    onChange={(e) => {
                      const [h, m] = e.target.value.split(':').map(Number);
                      if (Number.isFinite(h) && Number.isFinite(m)) {
                        patch({ lunchEndHour: h, lunchEndMinute: m });
                      }
                    }}
                    className="mt-1 w-full rounded-xl bg-[var(--bg)] px-3 py-2 text-sm text-white ring-1 ring-white/10"
                  />
                </div>
              </div>
            )}
            {recordsWithDifferentBreaks.length > 0 && (
              <button
                type="button"
                onClick={() => setShowApplyBreakSchedule(true)}
                className="mt-2 w-full rounded-xl bg-sky-500/15 px-3 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
              >
                기존 기록에 현재 휴게 기준 일괄 적용
              </button>
            )}
          </section>
          <p className="app-help">
            출근부터 퇴근까지 8시간 이상이면 휴게 합계를 빼요. 4시간 이상 8시간 미만은 최대 30분,
            4시간 미만은 0분을 적용해요.
          </p>
        </div>
      </SectionCard>

      {/* 3. 통상시급 및 연장 · 휴일 · 야간 수당 배율 */}
      <SectionCard
        id="settings-allowance"
        title="통상시급 · 수당 배율"
        description="회사 약정통상시급이 연봉 ÷ 209와 다르면 여기서 직접 입력하거나, 급여산출기 명세서 검산에서 자동 역산할 수 있어요."
      >
        <div className="mb-3 space-y-1.5">
          <DecimalInput
            label="약정 통상시급 (1.0배 · OT 계산 기준)"
            value={s.hourlyWage}
            onChange={(v) => patch({ hourlyWage: Math.max(0, Math.round(v * 100) / 100) })}
            suffix="원"
            compact
            maxDecimals={2}
          />
          {s.annualSalary > 0 && (() => {
            const autoWage = deriveFromAnnualSalary(s.annualSalary, s.annualDivisor, s.nonTaxableMonthly).hourlyWage;
            if (autoWage <= 0 || Math.abs(s.hourlyWage - autoWage) < 0.01) return null;
            return (
              <button
                type="button"
                onClick={() => patch({ hourlyWage: autoWage })}
                className="text-caption font-semibold text-sky-300 underline-offset-2 hover:underline"
              >
                연봉 ÷ 209 기본값({autoWage.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원)으로 복원
              </button>
            );
          })()}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <DecimalInput
            label="평일 잔업 · 조출 (기본 1.5)"
            value={s.overtimeMultiplier}
            onChange={(v) => patch({ overtimeMultiplier: Math.max(1, v || 1.5) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
          <DecimalInput
            label="휴일 근무 8h까지 (기본 1.5)"
            value={s.holidayMultiplier}
            onChange={(v) => patch({ holidayMultiplier: Math.max(1, v || 1.5) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
          <DecimalInput
            label="휴일 잔업 8h초과 (기본 2.0)"
            value={s.holidayOvertimeMultiplier}
            onChange={(v) => patch({ holidayOvertimeMultiplier: Math.max(1, v || 2.0) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
          <DecimalInput
            label="야간 추가 가산 (기본 +0.5)"
            value={s.nightAddMultiplier}
            onChange={(v) => patch({ nightAddMultiplier: Math.max(0, v) })}
            suffix="배"
            compact
            maxDecimals={2}
          />
        </div>
      </SectionCard>

      {/* 4. 세금 · 4대보험 계산 방식 */}
      <SectionCard
        id="settings-tax"
        title="세금 · 4대보험"
        description="월급에서 공제되는 소득세와 4대보험을 계산하는 기준이에요."
      >
        <ToggleSwitch
          label="국세청 세금표 자동 계산 (2026)"
          description="끄면 아래에 직접 입력한 고정 소득세율(%)로 계산해요"
          checked={s.useSimplifiedTaxTable}
          onChange={(next) => patch({ useSimplifiedTaxTable: next })}
        />

        {s.useSimplifiedTaxTable ? (
          <>
            <div>
              <div className="mb-1.5 text-xs font-medium text-slate-400">
                매달 떼는 세금 비율 (회사에 신청한 비율, 보통 100%)
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  [80, '80% (적게)'],
                  [100, '100% (기본)'],
                  [120, '120% (많이)'],
                ].map(([pct, label]) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => patch({ taxWithholdingPercent: Number(pct) })}
                    className={`rounded-lg py-2 text-xs font-bold transition ${
                      s.taxWithholdingPercent === pct
                        ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/60'
                        : 'bg-[var(--surface)] text-slate-400 ring-1 ring-white/8'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <DecimalInput
                label="부양가족 (본인포함)"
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
                label="미세 보정 (기본 1)"
                value={s.taxCalibrationFactor}
                onChange={(v) =>
                  patch({ taxCalibrationFactor: Math.min(1.5, Math.max(0.5, v || 1.0)) })
                }
                compact
                maxDecimals={4}
              />
            </div>

            {Math.abs(s.taxCalibrationFactor - 1.0) >= 0.001 && (
              <div className="flex items-center justify-between rounded-xl bg-[var(--surface)] px-3 py-2 text-xs">
                <span className="text-sky-300 tabular-nums">
                  명세서 기준 세금 미세 보정 적용 중 (×{s.taxCalibrationFactor.toFixed(4)})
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
            label="직접 입력 소득세율 (예: 6.19)"
            value={Number((s.incomeTaxRate * 100).toFixed(4))}
            onChange={(pct) => patch({ incomeTaxRate: Math.min(0.5, Math.max(0, pct / 100)) })}
            suffix="%"
            compact
            maxDecimals={4}
          />
        )}

        <ToggleSwitch
          label="4대보험 자동 계산"
          description="끄면 월급명세서에 적힌 고정 금액을 직접 넣을 수 있어요"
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
            label="고용보험 요율 (기본 0.9%)"
            value={Number((s.employmentInsuranceRate * 100).toFixed(3))}
            onChange={(pct) =>
              patch({ employmentInsuranceRate: Math.min(0.1, Math.max(0, pct / 100)) })
            }
            suffix="%"
            compact
            maxDecimals={3}
          />
          <MoneyInput
            label="노조비 · 고정 공제 (원)"
            value={s.unionFee}
            onChange={(v) => patch({ unionFee: v })}
            showReadable={false}
            compact
          />
        </div>
      </SectionCard>

      {/* 5. 데이터 백업 · 기기 옮기기 */}
      <SectionCard
        id="settings-backup"
        title="백업 · 기기 옮기기"
        description="모든 기록은 서버가 아닌 내 폰에만 저장돼요. 기기를 바꾸거나 백업할 때 사용하세요."
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            id="btn-export-json"
            type="button"
            onClick={handleExportDownload}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-100 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>백업 파일 저장</span>
          </button>
          <button
            id="btn-import-json"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-100 hover:bg-slate-700"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>백업 파일 불러오기</span>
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
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--surface)] py-2 text-xs font-semibold text-slate-300 ring-1 ring-white/8 hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>백업 텍스트 복사</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--surface)] py-2 text-xs font-semibold text-slate-300 ring-1 ring-white/8 hover:bg-slate-800"
          >
            <span>텍스트 붙여넣기 복원</span>
          </button>
        </div>

        {showPasteBox && (
          <div className="space-y-2">
            <textarea
              rows={4}
              value={pasteJson}
              onChange={(e) => setPasteJson(e.target.value)}
              placeholder='복사한 백업 텍스트를 여기에 붙여넣으세요'
              className="w-full rounded-xl bg-[var(--surface)] p-2.5 font-mono text-xs text-slate-200 ring-1 ring-white/10"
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

      </SectionCard>

      <SectionCard
        id="settings-reset"
        title="데이터 초기화"
        description="급여 설정과 근무 기록 등을 지워요. 필요한 기록은 먼저 백업해 주세요."
        danger
      >
        <button
          type="button"
          onClick={() => setShowResetConfirm(true)}
          className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-bold text-[var(--ot-over)] ring-1 ring-inset ring-[var(--ot-over)]/50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>전체 데이터 0원 초기화</span>
        </button>
      </SectionCard>

      <button
        type="button"
        onClick={onOpenPatchNotes}
        className="flex min-h-11 w-full items-center justify-between rounded-xl bg-slate-800 px-4 text-sm font-semibold text-slate-100 hover:bg-slate-700"
      >
        <span>패치 내역</span>
        <span className="text-xs text-slate-300">v2.2.12 이후 보기</span>
      </button>

      {/* 앱 환경 정보 & 비영리 저작권 푸터 */}
      <div className="space-y-1 px-1 pb-2 text-xs text-slate-400">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Smartphone className="h-3.5 w-3.5" />
            <span>{bridgeActive ? 'Android 상시알림 · 위치 연동 지원' : '웹 PWA 로컬 전용 모드'}</span>
          </div>
          <span>웹 v{WEB_VERSION}</span>
        </div>
        <div className="text-caption text-slate-400">
          © 2026 EhdQkddhdld · 비영리 개인 사용 전용 (상업적 이용 금지)
        </div>
        <div className="text-caption text-slate-400">made by 충전실 마스터이</div>
      </div>

      {showApplyBreakSchedule && recordsWithDifferentBreaks.length > 0 && (
        <ConfirmModal
          title="기존 기록에 휴게 기준을 일괄 적용할까요?"
          message={`전체 기간에서 ${recordsWithDifferentBreaks.length}건의 휴게를 ${breakSchedule}분, 하루 정규 기준을 ${formatDurationKorean(getRegularHoursPerDay(s))}으로 적용해요. 직접 입력한 휴게도 바뀌고 실근무·OT·급여가 다시 계산돼요.`}
          confirmLabel="일괄 적용"
          onCancel={() => setShowApplyBreakSchedule(false)}
          onConfirm={() => {
            onApplyBreakSchedule(new Set(recordsWithDifferentBreaks.map((record) => record.id)), breakSchedule);
            setShowApplyBreakSchedule(false);
          }}
        />
      )}

      {pendingImport && (
        <ConfirmModal
          title="백업을 복원할까요?"
          message={`현재 급여 설정과 기록을 백업 내용으로 바꿉니다. 백업에 근무 기록 ${pendingImport.records.length}건, 기간 상여·조정 ${pendingImport.adjustments.length}건이 있어요.`}
          confirmLabel="백업 복원"
          onCancel={() => setPendingImport(null)}
          onConfirm={() => {
            onImportState(pendingImport);
            setPendingImport(null);
            setPasteJson('');
            setShowPasteBox(false);
            notify('백업 데이터를 복원했습니다.');
          }}
        />
      )}

      {showResetConfirm && (
        <ConfirmModal
          title="전체 데이터를 초기화할까요?"
          message="급여 설정, 근무 기록, 기간 상여 내역과 급여산출 임시 입력값을 지웁니다. 필요하면 먼저 백업 파일을 저장해 주세요."
          confirmLabel="전체 초기화"
          danger
          onCancel={() => setShowResetConfirm(false)}
          onConfirm={() => {
            onResetAll();
            setShowResetConfirm(false);
            notify('급여 데이터와 급여산출 임시 입력값을 초기화했습니다.');
          }}
        />
      )}
    </div>
  );
}

function SectionCard({
  id,
  title,
  danger = false,
  description,
  children,
}: {
  id: string;
  title: string;
  danger?: boolean;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-6 space-y-3.5 border-t border-[var(--line)] pt-5"
    >
      <div>
        {/* 그룹 라벨 13px (spec 7) */}
        <h2
          id={`${id}-title`}
          tabIndex={-1}
          className={`text-caption ${danger ? 'text-[var(--ot-over)]' : 'text-[var(--text2)]'}`}
        >{title}</h2>
        {description && (
          <p className="ds-cap mt-1">{description}</p>
        )}
      </div>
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


function AttendanceTextSettings({ notify }: { notify: (message: string) => void }) {
  const fields = [
    ['inTitle', '출근 알림 제목', 80], ['inBody', '출근 알림 내용', 240],
    ['outTitle', '퇴근 알림 제목', 80], ['outBody', '퇴근 알림 내용', 240],
  ] as const;
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    try {
      const raw = window.SalaryNativeBridge?.getAttendanceNotificationText?.();
      const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      return Object.fromEntries(
        fields.map(([key]) => [key, typeof saved?.[key] === 'string' ? saved[key] : '']),
      );
    } catch {
      return Object.fromEntries(fields.map(([key]) => [key, '']));
    }
  });

  return (
    <details className="rounded-xl bg-[var(--surface)] p-3 ring-1 ring-white/8">
      <summary className="cursor-pointer text-sm font-semibold text-slate-100">출퇴근 알림 문구</summary>
      <p className="app-help mt-2">비워 두고 저장하면 해당 항목은 기본 문구를 사용해요.</p>
      {fields.map(([key, label, limit]) => (
        <label key={key} className="mt-3 block">
          {label}
          <input type="text" value={draft[key]} maxLength={limit} placeholder="기본 문구 사용"
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
            className="mt-1 w-full rounded-lg bg-slate-800 px-3 py-2 text-white" />
        </label>
      ))}
      <button type="button" className="mt-3 min-h-11 w-full rounded-lg bg-slate-800 font-semibold text-sky-300"
        onClick={() => {
          let ok = false;
          try {
            ok = Boolean(window.SalaryNativeBridge?.saveAttendanceNotificationText?.(JSON.stringify(draft)));
          } catch {
            ok = false;
          }
          notify(ok ? '출퇴근 알림 문구를 저장했어요.' : '알림 문구를 저장하지 못했어요.');
        }}>
        알림 문구 저장
      </button>
    </details>
  );
}
