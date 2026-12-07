import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Moon,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  addDays,
  computeClockOutOptions,
  isNightHour,
  isWeekend,
  localDateTimeToMillis,
  snapClockOutMillis,
  todayLocalDateStr,
} from '../domain/calculator';
import {
  formatDurationKorean,
  formatHours,
  formatTime,
  formatWon,
} from '../domain/formatters';
import {
  type ActiveSession,
  type SalarySettings,
  getFixedBaseTotal,
  getRegularHoursPerDay,
} from '../domain/models';
import { daysUntilClose, type PaySnapshot } from '../domain/paySnapshot';
import { ConfirmModal } from './FormControls';
import { PayDisplayToggle } from './PayDisplayToggle';
import { useBackOverlay } from './backNavigation';

export interface ClockOutPromptRequest {
  sessionStartMillis?: number;
  referenceMillis?: number;
}

interface HomeViewProps {
  showAfterTax: boolean;
  onShowAfterTaxChange: (value: boolean) => void;
  settings: SalarySettings;
  pay: PaySnapshot;
  onOpenCurrentHistory: () => void;
  activeSession: ActiveSession | null;
  clockOutRequest: ClockOutPromptRequest | null;
  onClockOutRequestHandled: () => void;
  onClockIn: (isHoliday: boolean) => void;
  onClockInWithPreset: (hour: number, minute: number, isHoliday: boolean, dayOffset?: number) => void;
  onClockOut: (endEpochMillis?: number) => void;
  onCancelActiveSession: () => void;
  onToggleActiveHoliday: (isHoliday: boolean) => void;
  onOpenWizard: () => void;
}

const PRESETS = [
  { label: '06:30', sub: '조출', hour: 6, minute: 30 },
  { label: '07:00', sub: '조출', hour: 7, minute: 0 },
  { label: '07:30', sub: '조출', hour: 7, minute: 30 },
  { label: '08:30', sub: '정규', hour: 8, minute: 30 },
] as const;

export function HomeView({
  showAfterTax,
  onShowAfterTaxChange,
  settings,
  pay,
  onOpenCurrentHistory,
  activeSession,
  clockOutRequest,
  onClockOutRequestHandled,
  onClockIn,
  onClockInWithPreset,
  onClockOut,
  onCancelActiveSession,
  onToggleActiveHoliday,
  onOpenWizard,
}: HomeViewProps) {
  const [idleHoliday, setIdleHoliday] = useState(() => isWeekend(todayLocalDateStr()));
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showCustomStartModal, setShowCustomStartModal] = useState(false);
  const [clockOutPrompt, setClockOutPrompt] = useState<{
    referenceMillis: number;
    sessionStartMillis: number;
  } | null>(null);

  useEffect(() => {
    if (!clockOutRequest) return;
    if (
      activeSession &&
      (clockOutRequest.sessionStartMillis === undefined ||
        clockOutRequest.sessionStartMillis === activeSession.rawStartEpochMillis)
    ) {
      setClockOutPrompt({
        referenceMillis: clockOutRequest.referenceMillis ?? Date.now(),
        sessionStartMillis: activeSession.rawStartEpochMillis,
      });
    }
    onClockOutRequestHandled();
  }, [clockOutRequest, activeSession, onClockOutRequestHandled]);

  const { today: todayStr, nowMillis, daily: dailySummary, week, currentAccrued, currentPeriod, todayLiveSnapshot: liveSnapshot } = pay;
  const nowDate = new Date(nowMillis);
  const isNightNow = isNightHour(nowDate.getHours(), settings);
  const liveShift = liveSnapshot?.shift;
  const closeDays = daysUntilClose(todayStr, currentPeriod);
  const fixedBaseTotal = getFixedBaseTotal(settings);
  const currentHoliday = activeSession ? activeSession.isHoliday : idleHoliday;
  const activeRecLabel = activeSession ? formatTime(activeSession.recognizedStartEpochMillis) : null;
  const weeklyOtHours = week.overtime;
  const weeklyBaseHours = getRegularHoursPerDay(settings) * 5;
  const weeklyOtLimit = Math.max(0, 52 - weeklyBaseHours);
  const weeklyOtRatio = weeklyOtLimit > 0 ? weeklyOtHours / weeklyOtLimit : Number(weeklyOtHours > 0);
  const weeklyOtPct = Math.min(100, Math.round(weeklyOtRatio * 100));
  const weeklyOtRemaining = Math.max(0, weeklyOtLimit - weeklyOtHours);
  const weeklyOtOver = Math.max(0, weeklyOtHours - weeklyOtLimit);
  const weeklyBarColor =
    weeklyOtRatio >= 10.5 / 12
      ? 'bg-rose-500'
      : weeklyOtRatio >= 8 / 12
        ? 'bg-amber-400'
        : 'bg-emerald-500';
  const weeklyTextColor =
    weeklyOtRatio >= 10.5 / 12
      ? 'text-rose-400'
      : weeklyOtRatio >= 8 / 12
        ? 'text-amber-300'
        : 'text-emerald-400';


  return (
    <div className="space-y-3.5">
      {/* 최초 실행 (0원 상태) 안내 배너 */}
      {!settings.isConfigured && fixedBaseTotal === 0 && (
        <section className="rounded-2xl bg-[#0e2230] p-3.5 ring-1 ring-sky-400/35">
          <div className="flex items-center gap-1.5 text-sm font-bold text-sky-300">
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>내 급여 정보를 먼저 설정해 주세요 (0원 시작)</span>
          </div>
          <p className="app-help mt-1">
            근로계약서 연봉이나 직전 월급명세서를 넣으면 통상시급(1.0배)과 2026 간이세액표를
            자동으로 맞춰 드립니다.
          </p>
          <button
            id="btn-open-wizard-banner"
            type="button"
            onClick={onOpenWizard}
            className="mt-2.5 w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.99]"
          >
            급여산출 마법사 시작하기
          </button>
        </section>
      )}

      {/* 최상단 메인 카드: 오늘 출퇴근 + 대형 실시간 티커 */}
      <section className="rounded-2xl bg-[#111827] p-4 shadow-lg ring-1 ring-white/8">
        {/* 상단 헤더: 왼쪽 근무 상태 + 오른쪽 큰 현재 시각/날짜 & 평일/휴일 토글 */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  activeSession ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span
                className={`text-base font-extrabold ${
                  activeSession ? 'text-emerald-400' : 'text-white'
                }`}
              >
                {activeSession ? '현재 근무 중' : '오늘 출근 전'}
              </span>
              <button
                id="btn-toggle-holiday"
                type="button"
                onClick={() => {
                  if (activeSession) {
                    onToggleActiveHoliday(!activeSession.isHoliday);
                  } else {
                    setIdleHoliday((v) => !v);
                  }
                }}
                className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                  currentHoliday
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
                    : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/10 hover:text-slate-200'
                }`}
              >
                {currentHoliday ? '휴일 ON' : '평일'}
              </button>
            </div>

            <div className="mt-1.5 text-xs text-slate-400 tabular-nums">
              {activeSession ? (
                <span>
                  출근{' '}
                  <strong className="text-slate-200">
                    {todayLocalDateStr(activeSession.recognizedStartEpochMillis) !== todayStr
                      ? '어제 '
                      : ''}
                    {formatTime(activeSession.recognizedStartEpochMillis)}
                  </strong>
                  {liveShift ? ` · 누적 ${formatHours(liveShift.totalWorkedHours)}` : ''}
                </span>
              ) : (
                <span>
                  정규 {String(settings.regularStartHour).padStart(2, '0')}:
                  {String(settings.regularStartMinute).padStart(2, '0')} ·{' '}
                  {settings.enableClockInSnap ? `${settings.clockInUnitMinutes}분 스냅 ON` : '실제 시각'}
                </span>
              )}
            </div>
          </div>

          {/* 큼직한 현재 시각 & 날짜 */}
          <div className="shrink-0 text-right">
            <div className="tabular-nums text-2xl font-extrabold leading-none tracking-tight text-sky-300">
              {formatTime(nowMillis)}
            </div>
            <div className="mt-1 text-xs font-semibold text-slate-300">
              {`${nowDate.getMonth() + 1}월 ${nowDate.getDate()}일 (${['일', '월', '화', '수', '목', '금', '토'][nowDate.getDay()]})`}
            </div>
          </div>
        </div>

        {/* 오늘 대형 실시간 일 급여 티커 (근무 중) OR 오늘 완료된 일 급여 요약 (퇴근 후) */}
        {(() => {
          if (activeSession && liveSnapshot) {
            const liveGross = liveSnapshot.totalLiveWon;
            const liveNet = liveSnapshot.net;
            const liveTax = Math.max(0, liveGross - liveNet);
            const displayWon = showAfterTax ? liveNet : liveGross;
            const displayPerSec = showAfterTax
              ? (liveGross > 0 ? liveSnapshot.perSecRate * liveNet / liveGross : liveSnapshot.perSecRate)
              : liveSnapshot.perSecRate;
            const liveNetPct =
              liveGross > 0 ? Math.min(100, Math.max(0, Math.round((liveNet / liveGross) * 100))) : 100;
            const liveTaxPct = liveGross > 0 ? 100 - liveNetPct : 0;

            return (
              <div className="mt-3.5 rounded-2xl bg-[#0b1120] p-4 ring-1 ring-white/10">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-bold text-emerald-300">
                      {liveSnapshot.modeLabel}
                    </span>
                    <PayDisplayToggle
                      idPrefix="btn-home-pay"
                      showAfterTax={showAfterTax}
                      onShowAfterTaxChange={onShowAfterTaxChange}
                    />
                  </div>
                  <span className="tabular-nums font-mono text-base font-bold text-slate-200">
                    {liveSnapshot.timerText}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                  <div id="home-live-pay" className="tabular-nums text-4xl font-black tracking-tight text-white sm:text-5xl">
                    {formatWon(displayWon)}
                  </div>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 tabular-nums text-xs font-bold text-emerald-300">
                    +{displayPerSec.toFixed(2)}원/초
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-400 tabular-nums">
                  {showAfterTax ? (
                    <span>
                      세전 {formatWon(liveGross)} · 세금·공제{' '}
                      <strong className="text-rose-400">
                        {liveTax > 0 ? `-${formatWon(liveTax)}` : '0원'}
                      </strong>
                    </span>
                  ) : (
                    <span>
                      정규 {formatWon(liveSnapshot.baseAccrued)} + 수당{' '}
                      <strong className="text-emerald-400">
                        {formatWon(liveSnapshot.extraAccrued)}
                      </strong>
                    </span>
                  )}
                  <span>
                    정규 {formatHours(getRegularHoursPerDay(settings))}{' '}
                    {Math.round(liveSnapshot.progressFraction * 100)}%
                  </span>
                </div>

                {showAfterTax ? (
                  <div id="ticker-tax-gauge" className="mt-2">
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-500"
                        style={{ width: `${liveGross > 0 ? liveNetPct : 0}%` }}
                      />
                      <div
                        className="h-full bg-rose-500/85 transition-all duration-500"
                        style={{ width: `${liveGross > 0 ? liveTaxPct : 0}%` }}
                      />
                    </div>
                    {liveGross > 0 && (
                      <div className="mt-1 flex items-center justify-between tabular-nums text-caption">
                        <span className="text-emerald-400">실수령 {liveNetPct}%</span>
                        <span className="text-rose-400">세금·공제 {liveTaxPct}%</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${Math.round(liveSnapshot.progressFraction * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            );
          }

          if (dailySummary.hasWork) {
            const dailyGross = dailySummary.gross;
            const dailyNet = dailySummary.net;
            const dailyTax = Math.max(0, dailyGross - dailyNet);
            const details = showAfterTax
              ? [
                  ['세전', formatWon(dailyGross), 'text-slate-100'],
                  ['공제', dailyTax > 0 ? `-${formatWon(dailyTax)}` : '0원', 'text-rose-300'],
                ]
              : [
                  ['기본', formatWon(dailySummary.dailyBasePay), 'text-slate-100'],
                  ['수당', formatWon(dailySummary.extraPay), 'text-emerald-300'],
                ];

            return (
              <section aria-labelledby="home-daily-title" className="mt-3.5 rounded-2xl bg-[#0b1120] px-4 py-3 ring-1 ring-white/10">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <h2 id="home-daily-title" className="text-base font-bold text-slate-100">오늘 예상 급여</h2>
                  <PayDisplayToggle
                    idPrefix="btn-home-pay"
                    showAfterTax={showAfterTax}
                    onShowAfterTaxChange={onShowAfterTaxChange}
                  />
                </div>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
                  <p id="home-daily-pay" className="whitespace-nowrap tabular-nums text-3xl font-black text-white">
                    {formatWon(showAfterTax ? dailyNet : dailyGross)}
                  </p>
                  <p className="inline-flex items-baseline gap-2 whitespace-nowrap rounded-lg bg-slate-800/75 px-2.5 py-1">
                    <span className="text-caption font-semibold text-slate-300">실근무</span>
                    <strong id="home-daily-hours" className="tabular-nums text-base font-extrabold text-slate-50">
                      {formatDurationKorean(dailySummary.totalWorkedHours)}
                    </strong>
                  </p>
                </div>
                <dl id="home-daily-breakdown" className="mt-3 space-y-1 border-t border-white/10 pt-2 text-sm">
                  {details.map(([label, value, color]) => (
                    <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                      <dt className="font-medium text-slate-300">{label}</dt>
                      <dd className={`whitespace-nowrap text-right font-semibold tabular-nums ${color}`}>{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          }

          return null;
        })()}

        {/* 조출 / 정규 + 새벽·야간 직접 지정 5칸 프리셋 */}
        <div className="mt-3.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">
              {activeSession ? '출근 시각 변경' : '출근 시각 빠른 지정'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption font-semibold tabular-nums ${
                isNightNow
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40'
                  : 'bg-slate-800/90 text-slate-400'
              }`}
            >
              <Moon className="h-2.5 w-2.5" />
              {isNightNow
                ? `야간 +${settings.nightAddMultiplier}배 적용 중`
                : `야간 ${String(settings.nightStartHour).padStart(2, '0')}~${String(settings.nightEndHour).padStart(2, '0')}시 (+${settings.nightAddMultiplier}배)`}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {PRESETS.map((p) => {
              const isSelected = activeRecLabel === p.label;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onClockInWithPreset(p.hour, p.minute, currentHoliday, 0)}
                  className={`rounded-xl py-2 text-center transition active:scale-[0.98] ${
                    isSelected
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/70'
                      : 'bg-[#0b1120] text-slate-200 ring-1 ring-white/8 hover:bg-slate-800'
                  }`}
                >
                  <div className="tabular-nums text-xs font-bold">{p.label}</div>
                  <div
                    className={`text-caption ${isSelected ? 'text-sky-300' : 'text-slate-400'}`}
                  >
                    {p.sub}
                  </div>
                </button>
              );
            })}
            {(() => {
              const isCustomActive =
                activeRecLabel !== null && !PRESETS.some((p) => p.label === activeRecLabel);
              return (
                <button
                  id="btn-custom-start-time"
                  type="button"
                  onClick={() => setShowCustomStartModal(true)}
                  className={`rounded-xl py-2 text-center transition active:scale-[0.98] ${
                    isCustomActive
                      ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/70'
                      : 'bg-[#0b1120] text-slate-200 ring-1 ring-white/8 hover:bg-slate-800'
                  }`}
                >
                  <div className="tabular-nums text-xs font-bold">
                    {isCustomActive ? activeRecLabel : '직접'}
                  </div>
                  <div
                    className={`text-caption ${isCustomActive ? 'text-amber-300' : 'text-slate-400'}`}
                  >
                    새벽·야간
                  </div>
                </button>
              );
            })()}
          </div>
        </div>

        {/* 원터치 출근하기 / 퇴근하기 버튼 (+ 출근 취소) */}
        <div className="mt-3 flex gap-2">
          <button
            id="btn-clock-toggle"
            type="button"
            onClick={() => {
              if (activeSession) {
                const clockOutAt = Date.now();
                if (settings.promptOnManualClockOut) {
                  setClockOutPrompt({
                    referenceMillis: clockOutAt,
                    sessionStartMillis: activeSession.rawStartEpochMillis,
                  });
                } else {
                  onClockOut();
                }
              } else {
                onClockIn(idleHoliday);
              }
            }}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition active:scale-[0.99] ${
              activeSession
                ? 'bg-rose-500 text-white hover:bg-rose-400'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            }`}
          >
            {activeSession ? (
              <>
                <Square className="h-4 w-4 fill-current" />
                <span>
                  {settings.promptOnManualClockOut ? '퇴근하기 (시각 선택)' : '퇴근하기 (기록 저장)'}
                </span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>출근하기{settings.enableClockInSnap ? ` (${settings.clockInUnitMinutes}분 스냅)` : ''}</span>
              </>
            )}
          </button>

          {activeSession && (
            <button
              type="button"
              aria-label="출근 취소"
              title="출근 취소"
              onClick={() => setShowCancelModal(true)}
              className="flex items-center justify-center rounded-xl bg-slate-800 px-3.5 text-slate-300 transition hover:bg-slate-700 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-emerald-300">이번 주 누적</h2>
          <PayDisplayToggle idPrefix="btn-home-week" showAfterTax={showAfterTax} onShowAfterTaxChange={onShowAfterTaxChange} />
        </div>
        <div id="home-week-pay" className="mt-1 text-2xl font-black tabular-nums">{formatWon(showAfterTax ? week.netPay : week.gross)}</div>
        <p className="app-help mt-1">{formatDurationKorean(week.hours)} 실근무 · 이번 주(월~일) 확정 기록과 진행 중 근무 합계예요.</p>
        {week.crossesPeriod && <span className="mt-1 inline-block text-xs text-sky-300">(이전 정산분 포함)</span>}
        <div
          id="weekly-overtime-card"
          className="mt-2.5 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/6"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-300">
              이번 주 OT ({week.startDate.slice(5)}~{week.endDate.slice(5)})
            </span>
            <span className={`tabular-nums font-extrabold ${weeklyTextColor}`}>
              {formatHours(weeklyOtHours)} / {+weeklyOtLimit.toFixed(2)}h
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${weeklyBarColor}`}
              style={{ width: `${weeklyOtPct}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between tabular-nums text-caption text-slate-400">
            <span>주 52h 기준 · 기본 {+weeklyBaseHours.toFixed(2)}h</span>
            <span className={`font-semibold ${weeklyTextColor}`}>
              {weeklyOtOver > 0
                ? `OT 기준 ${formatHours(weeklyOtOver)} 초과`
                : `남은 OT ${formatHours(weeklyOtRemaining)}`}
            </span>
          </div>
        </div>

      </section>
      <button id="home-month-shortcut" type="button" onClick={onOpenCurrentHistory}
        className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-[#111827] px-4 py-3 text-left text-xs ring-1 ring-white/8">
        <span>이번 정산 누적 <strong id="home-month-pay" className="text-emerald-300">{formatWon(showAfterTax ? currentAccrued.netPay : currentAccrued.gross)}</strong></span>
        <span className="text-slate-300">{closeDays === 0 ? '오늘 마감' : `마감 D-${closeDays}`} →</span>
      </button>

      {showCancelModal && (
        <ConfirmModal
          title="현재 출근을 취소할까요?"
          message="근무 기록을 남기지 않고 퇴근 상태로 되돌립니다."
          confirmLabel="출근 취소"
          danger
          onCancel={() => setShowCancelModal(false)}
          onConfirm={() => {
            onCancelActiveSession();
            setShowCancelModal(false);
          }}
        />
      )}

      {showCustomStartModal && (
        <CustomStartTimeModal
          isWorking={activeSession !== null}
          initialTime={
            activeSession
              ? formatTime(activeSession.recognizedStartEpochMillis)
              : '05:00'
          }
          initialDayOffset={
            activeSession &&
            todayLocalDateStr(activeSession.recognizedStartEpochMillis) !== todayStr
              ? -1
              : 0
          }
          onClose={() => setShowCustomStartModal(false)}
          onApply={(h, m, dayOffset) => {
            onClockInWithPreset(h, m, currentHoliday, dayOffset);
            setShowCustomStartModal(false);
          }}
        />
      )}

      {clockOutPrompt && activeSession?.rawStartEpochMillis === clockOutPrompt.sessionStartMillis && (
        <ManualClockOutModal
          key={clockOutPrompt.sessionStartMillis}
          referenceMillis={clockOutPrompt.referenceMillis}
          nowMillis={nowMillis}
          activeSession={activeSession}
          settings={settings}
          showAfterTax={showAfterTax}
          previewClockOut={pay.previewClockOut}
          onClose={() => setClockOutPrompt(null)}
          onConfirm={(endMillis) => {
            onClockOut(endMillis);
            setClockOutPrompt(null);
          }}
        />
      )}
    </div>
  );
}

const DAWN_NIGHT_CHIPS = [
  { label: '05:00', sub: '새벽 조출', hour: 5, minute: 0 },
  { label: '05:30', sub: '새벽 조출', hour: 5, minute: 30 },
  { label: '06:00', sub: '조출', hour: 6, minute: 0 },
  { label: '20:00', sub: '야간 출근', hour: 20, minute: 0 },
  { label: '21:00', sub: '야간 출근', hour: 21, minute: 0 },
  { label: '22:00', sub: '심야 출근', hour: 22, minute: 0 },
] as const;

function CustomStartTimeModal({
  isWorking,
  initialTime,
  initialDayOffset,
  onClose,
  onApply,
}: {
  isWorking: boolean;
  initialTime: string;
  initialDayOffset: number;
  onClose: () => void;
  onApply: (hour: number, minute: number, dayOffset: number) => void;
}) {
  const overlay = useBackOverlay(onClose);
  const [dayOffset, setDayOffset] = useState(initialDayOffset);
  const [timeStr, setTimeStr] = useState(initialTime);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [h, m] = timeStr.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;
    onApply(h, m, dayOffset);
  };

  return (
    <div ref={overlay} className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
      <form
        role="dialog"
        aria-modal="true"
        aria-label="출근 시각 직접 지정"
        onSubmit={handleSubmit}
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">새벽 · 야간 출근 시각 직접 지정</h3>
            <p className="app-help mt-1">
              새벽 5시 조출(야간 중첩 자동 적용)이나 야간 교대 출근 시각을 자유롭게 지정하세요.
            </p>
          </div>
          <button type="button" aria-label="닫기" onClick={onClose} className="rounded-lg p-1 text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 오늘 / 어제 선택 (자정 지난 야간 근무 대응) */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setDayOffset(0)}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              dayOffset === 0
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/60'
                : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8'
            }`}
          >
            오늘 출근
          </button>
          <button
            type="button"
            onClick={() => setDayOffset(-1)}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              dayOffset === -1
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/60'
                : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8'
            }`}
          >
            어제 출근 (야간 교대)
          </button>
        </div>

        {/* 새벽 / 야간 원터치 칩 */}
        <div className="mt-3">
          <div className="mb-1.5 text-[11px] font-medium text-slate-400">새벽 · 야간 빠른 선택</div>
          <div className="grid grid-cols-3 gap-1.5">
            {DAWN_NIGHT_CHIPS.map((c) => {
              const selected = timeStr === c.label;
              return (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => setTimeStr(c.label)}
                  className={`rounded-xl py-2 text-center transition ${
                    selected
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/70'
                      : 'bg-[#0b1120] text-slate-200 ring-1 ring-white/8 hover:bg-slate-800'
                  }`}
                >
                  <div className="tabular-nums text-xs font-bold">{c.label}</div>
                  <div className="text-caption text-slate-400">{c.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 자유 시각 입력 */}
        <div className="mt-3.5">
          <label className="block text-[11px] font-medium text-slate-400">직접 시각 선택</label>
          <input
            type="time"
            value={timeStr}
            onChange={(e) => setTimeStr(e.target.value)}
            required
            className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-3 text-base font-bold tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
          />
        </div>

        <button
          type="submit"
          className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
        >
          {isWorking
            ? `${dayOffset < 0 ? '어제 ' : ''}${timeStr}로 출근 시각 변경`
            : `${dayOffset < 0 ? '어제 ' : ''}${timeStr}로 출근 시작`}
        </button>
      </form>
    </div>
  );
}

function ManualClockOutModal({
  referenceMillis,
  nowMillis,
  activeSession,
  settings,
  showAfterTax,
  previewClockOut,
  onClose,
  onConfirm,
}: {
  referenceMillis: number;
  nowMillis: number;
  activeSession: ActiveSession;
  settings: SalarySettings;
  showAfterTax: boolean;
  previewClockOut: PaySnapshot['previewClockOut'];
  onClose: () => void;
  onConfirm: (endMillis: number) => void;
}) {
  const overlay = useBackOverlay(onClose);
  const [expanded, setExpanded] = useState(false);
  const [extraCount, setExtraCount] = useState(4);
  const [customTime, setCustomTime] = useState(() => formatTime(referenceMillis));
  const [customTimeError, setCustomTimeError] = useState(false);

  const unit = settings.clockOutUnitMinutes || 15;
  const range = settings.clockOutRangeMinutes || 30;
  const refDateStr = todayLocalDateStr(referenceMillis);
  const recognizedStart = activeSession.recognizedStartEpochMillis;
  const latestEnd = snapClockOutMillis(nowMillis, unit);
  const earliestEnd = recognizedStart - 86_400_000;
  const beforeStartMessage = `출근 시각(${formatTime(recognizedStart)})보다 빨라요`;

  const { primarySlots, expandedSlots } = useMemo(
    () => computeClockOutOptions(referenceMillis, unit, range, extraCount),
    [referenceMillis, unit, range, extraCount],
  );

  const renderSlotButton = (slotMillis: number, isPrimary: boolean) => {
    const isBeforeStart = slotMillis < recognizedStart;
    const isInvalid = slotMillis < earliestEnd || slotMillis > Math.max(referenceMillis, nowMillis);
    const slotDateStr = todayLocalDateStr(slotMillis);
    const dayPrefix = slotDateStr !== refDateStr ? '전날 ' : '';
    const preview = !isBeforeStart && !isInvalid ? previewClockOut(slotMillis) : null;
    const shift = preview?.shift?.shift;

    return (
      <button
        key={slotMillis}
        type="button"
        disabled={isInvalid}
        onClick={() => onConfirm(slotMillis)}
        className={`rounded-xl p-3 text-left transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35 ${
          isPrimary
            ? 'bg-rose-500/15 text-white ring-1 ring-rose-400/50 hover:bg-rose-500/25'
            : 'bg-[#0b1120] text-slate-200 ring-1 ring-white/10 hover:bg-slate-800'
        }`}
      >
        <div className="flex items-baseline justify-between gap-1">
          <span className="tabular-nums text-lg font-extrabold tracking-tight">
            {dayPrefix}
            {formatTime(slotMillis)}
          </span>
          <span className="text-caption font-semibold text-rose-300">퇴근</span>
        </div>
        {shift && preview?.shift ? (
          <div className="mt-1 tabular-nums text-[11px] text-slate-300">
            <span>실근무 {formatDurationKorean(shift.totalWorkedHours)}</span>
            <span className="ml-1.5 font-bold text-emerald-400" data-clockout-shift-pay>
              {formatWon(showAfterTax ? preview.shift.net : preview.shift.totalLiveWon)}
            </span>
            <div className="mt-1 text-slate-400">정산 누적 <span data-clockout-month-pay>{formatWon(showAfterTax ? preview.month.netPay : preview.month.gross)}</span></div>
            <div className="text-slate-400">이번 주 <span data-clockout-week-pay>{formatWon(showAfterTax ? preview.week.netPay : preview.week.gross)}</span></div>
          </div>
        ) : (
          <div className="mt-1 text-caption text-slate-400">{isInvalid ? '선택할 수 없는 시각' : '실근무 0시간 · 0원'}</div>
        )}
      </button>
    );
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [h, m] = customTime.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;

    let candidate = localDateTimeToMillis(refDateStr, h, m);
    // Near midnight allow choosing the prior evening, not a later future time.
    if (candidate > referenceMillis + 12 * 3600_000) {
      candidate = localDateTimeToMillis(addDays(refDateStr, -1), h, m);
    }
    if (candidate > Date.now() || snapClockOutMillis(candidate, unit) < earliestEnd) {
      setCustomTimeError(true);
      return;
    }
    onConfirm(candidate);
  };

  return (
    <div
      ref={overlay}
      id="modal-manual-clockout"
      role="dialog"
      aria-modal="true"
      aria-label="퇴근 시각 선택"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center"
    >
      <div className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-base font-bold text-white">
              <Clock className="h-4 w-4 text-rose-400" />
              <span>퇴근 했나요?</span>
            </div>
            <p className="mt-0.5 tabular-nums text-[11px] text-slate-400">
              현재 {formatTime(referenceMillis)} · 설정 범위 {range}분 ({unit}분 단위)
            </p>
            <p className="mt-1 text-[11px] text-slate-300">선택한 시각을 {unit}분 단위로 내림해 금액을 확정해요.
            </p>
            {latestEnd < recognizedStart && (
              <p className="mt-1 text-caption text-amber-300">{beforeStartMessage}. 저장하면 0시간으로 기록돼요.</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 1단계: 사용자 설정 범위만큼의 기본 퇴근 선택지 */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {primarySlots.map((slot) => renderSlotButton(slot, true))}
        </div>

        {/* 2단계: 질문 탭 확장 토글 */}
        <button
          id="btn-expand-clockout-options"
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-3 flex w-full items-center justify-between rounded-xl bg-slate-800/80 px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
        >
          <span>
            {expanded
              ? '추가 시간 · 직접 입력 접기'
              : '다른 시각 선택 (범위 확장 · 현재 시각 · 직접 입력)'}
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {expanded && (
          <div className="mt-3 space-y-3 border-t border-white/8 pt-3">
            {/* 이전 시간 확장 슬롯 */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-400">이전 {unit}분 단위 확장</span>
                {extraCount < 12 && (
                  <button
                    type="button"
                    onClick={() => setExtraCount((c) => Math.min(12, c + 4))}
                    className="font-semibold text-sky-300 hover:underline"
                  >
                    + 더 이전 보기
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {expandedSlots.map((slot) => renderSlotButton(slot, false))}
              </div>
            </div>

            {/* 현재 시각을 내림해 퇴근 */}
            <button
              id="btn-clockout-exact-now"
              type="button"
              onClick={() => onConfirm(Date.now())}
              className="flex w-full items-center justify-between rounded-xl bg-[#0b1120] px-3.5 py-2.5 text-xs font-semibold text-slate-200 ring-1 ring-white/10 hover:bg-slate-800 disabled:opacity-35"
            >
              <span>현재 시각 내림 저장</span>
              <span className="tabular-nums font-bold text-sky-300">
                {formatTime(latestEnd)}
              </span>
            </button>

            {/* 직접 시각 입력 */}
            <form onSubmit={handleCustomSubmit} className="space-y-2">
              <label className="block text-[11px] font-medium text-slate-400">
                직접 퇴근 시각 지정
              </label>
              <div className="flex gap-2">
                <input
                  type="time"
                  value={customTime}
                  onChange={(e) => {
                    setCustomTime(e.target.value);
                    setCustomTimeError(false);
                  }}
                  required
                  className="flex-1 rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm font-bold tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-400"
                >
                  저장
                </button>
              </div>
              {customTimeError && (
                <p role="alert" className="text-[11px] text-rose-300">
                  현재 시각보다 늦거나 출근 시각과 너무 먼 시간은 선택할 수 없어요.
                </p>
              )}
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

