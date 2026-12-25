import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Sparkles,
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
  formatWonPlain,
} from '../domain/formatters';
import {
  type ActiveSession,
  type SalarySettings,
  getFixedBaseTotal,
  getRegularHoursPerDay,
} from '../domain/models';
import { type PaySnapshot } from '../domain/paySnapshot';
import { ConfirmModal } from './FormControls';
import { PayDisplayToggle } from './PayDisplayToggle';
import { useBackOverlay } from './backNavigation';
import { formatKoreanDayLabel } from './TodaySlipCard';

export interface ClockOutPromptRequest {
  sessionStartMillis?: number;
  referenceMillis?: number;
  geofenceExitMillis?: number;
}

interface HomeViewProps {
  showAfterTax: boolean;
  onShowAfterTaxChange: (value: boolean) => void;
  settings: SalarySettings;
  pay: PaySnapshot;
  /** Kept for callers; the home shortcut to 기록 was removed (spec 5-6). */
  onOpenCurrentHistory?: () => void;
  activeSession: ActiveSession | null;
  hasClockedOutToday: boolean;
  clockOutRequest: ClockOutPromptRequest | null;
  onClockOutRequestHandled: () => void;
  onClockIn: (isHoliday: boolean) => void;
  onClockInWithPreset: (hour: number, minute: number, isHoliday: boolean, dayOffset?: number) => void;
  onClockOut: (endEpochMillis?: number) => boolean;
  onGeofenceClockOut: (sessionStartMillis: number, exitMillis: number, selectedEndMillis: number) =>
    'saved' | 'stale' | 'invalid';
  onCancelActiveSession: () => void;
  onToggleActiveHoliday: (isHoliday: boolean) => void;
  onOpenWizard: () => void;
  /** Hourly wage text already formatted for the current 세전/세후 view (e.g. "17,241원"). */
  hourlyWageLabel?: string;
  /** Reopens "오늘 명세서" after clock-out. */
  onOpenSlip?: () => void;
}

const HERO_SIZES = [56, 48, 44, 40] as const;

const PRESETS = [
  { label: '06:30', sub: '조출', hour: 6, minute: 30 },
  { label: '07:00', sub: '조출', hour: 7, minute: 0 },
  { label: '07:30', sub: '조출', hour: 7, minute: 30 },
  { label: '08:30', sub: '정규', hour: 8, minute: 30 },
] as const;

/**
 * 홈 게이지의 세후 공제 표시. 값은 홈 금액 줄과 같은 todayLiveSnapshot의 세전(totalLiveWon) · 세후(net)만 쓴다.
 * 공제액 = 세전 − 세후 (= 오늘 명세서의 소득세·지방세 + 4대보험 + 회비·고정공제). 계산 로직은 바꾸지 않는다.
 */
export function splitGaugeDeduction(gross: number, net: number, fillPct: number, showAfterTax: boolean) {
  const deductionWon = Math.max(0, gross - net);
  const ratio = gross > 0 ? Math.min(1, deductionWon / gross) : 0;
  const deductionFillPct = showAfterTax ? fillPct * ratio : 0;
  return {
    show: showAfterTax && gross > 0 && deductionWon > 0,
    deductionWon,
    deductionFillPct,
    netFillPct: fillPct - deductionFillPct,
  };
}

export function HomeView({
  showAfterTax,
  onShowAfterTaxChange,
  settings,
  pay,
  activeSession,
  hasClockedOutToday,
  clockOutRequest,
  onClockOutRequestHandled,
  onClockIn,
  onClockInWithPreset,
  onClockOut,
  onGeofenceClockOut,
  onCancelActiveSession,
  onToggleActiveHoliday,
  onOpenWizard,
  hourlyWageLabel,
  onOpenSlip,
}: HomeViewProps) {
  const [idleHoliday, setIdleHoliday] = useState(() => isWeekend(todayLocalDateStr()));
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showCustomStartModal, setShowCustomStartModal] = useState(false);
  const [clockOutPrompt, setClockOutPrompt] = useState<{
    referenceMillis: number;
    sessionStartMillis: number;
    geofenceExitMillis?: number;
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
        geofenceExitMillis: clockOutRequest.geofenceExitMillis,
      });
    }
    onClockOutRequestHandled();
  }, [clockOutRequest, activeSession, onClockOutRequestHandled]);

  const { today: todayStr, nowMillis, week, todayLiveSnapshot: liveSnapshot } = pay;
  useEffect(() => {
    setIdleHoliday(isWeekend(todayStr));
  }, [todayStr]);
  const nowDate = new Date(nowMillis);
  const isNightNow = isNightHour(nowDate.getHours(), settings);
  const liveShift = liveSnapshot?.shift;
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
  // OT state thresholds are the existing ratio rules (spec 5-6): < 8/12 ok, < 10.5/12 low, else over.
  const weeklyOtClass =
    weeklyOtRatio >= 10.5 / 12
      ? 'ds-ot-over'
      : weeklyOtRatio >= 8 / 12
        ? 'ds-ot-low'
        : 'ds-ot-ok';
  const dayLabel = formatKoreanDayLabel(nowMillis);
  const holidayLabel = currentHoliday ? '휴일' : '평일';
  const weekWon = showAfterTax ? week.netPay : week.gross;
  const slipStart = pay.daily.firstStartMillis;
  const slipEnd = pay.daily.lastEndMillis;

  const live = activeSession && liveSnapshot ? (() => {
    const liveGross = liveSnapshot.totalLiveWon;
    const liveNet = liveSnapshot.net;
    const displayWon = showAfterTax ? liveNet : liveGross;
    const displayPerSec = showAfterTax
      ? (liveGross > 0 ? liveSnapshot.perSecRate * liveNet / liveGross : liveSnapshot.perSecRate)
      : liveSnapshot.perSecRate;
    return { displayWon, displayPerSec };
  })() : null;

  const gaugeFillPct = Math.round((liveSnapshot?.progressFraction ?? 0) * 100);
  const tierClass = (() => {
    if (!liveSnapshot) return 'ds-tier-normal';
    if (liveSnapshot.isOnBreak) return 'ds-tier-break';
    const mult = liveSnapshot.currentMultiplier ?? 1.0;
    const isNight = Boolean(liveSnapshot.isNightNow);
    const isHol = Boolean(activeSession?.isHoliday);
    if (isHol) {
      if (isNight && mult >= 2.5) return 'ds-tier-holiday-night-ot';
      if (isNight) return 'ds-tier-holiday-night';
      return 'ds-tier-holiday';
    }
    if (isNight) return 'ds-tier-night';
    if (mult >= 1.5) return 'ds-tier-overtime';
    return 'ds-tier-normal';
  })();
  const gaugeDeduction = splitGaugeDeduction(
    liveSnapshot?.totalLiveWon ?? 0, liveSnapshot?.net ?? 0, gaugeFillPct, showAfterTax,
  );

  // Hero auto-shrink 56 → 48 → 44 → 40 when the amount and the rate/timer stack crowd one row (spec 5-4).
  const heroRowRef = useRef<HTMLDivElement>(null);
  const heroText = live ? formatWonPlain(live.displayWon) : '';
  useLayoutEffect(() => {
    const row = heroRowRef.current;
    if (!row) return;
    const fit = () => {
      const hero = row.querySelector<HTMLElement>('.ds-hero');
      const box = row.querySelector<HTMLElement>('.ds-ratebox');
      if (!hero || !box) return;
      for (const size of HERO_SIZES) {
        hero.style.setProperty('--hero', `${size}px`);
        const range = document.createRange();
        range.selectNodeContents(hero);
        const amount = range.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        const sameLine = b.top < amount.bottom;
        if (sameLine && b.left - amount.right >= 12 && b.right <= row.getBoundingClientRect().right + 0.5) break;
      }
    };
    fit();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    observer?.observe(row);
    let cancelled = false;
    document.fonts?.ready.then(() => { if (!cancelled) fit(); }).catch(() => undefined);
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [heroText, live?.displayPerSec, liveSnapshot?.timerText?.length]);

  return (
    <div className="ds-home">
      {/* 최초 실행 (0원 상태) 안내 */}
      {!settings.isConfigured && fixedBaseTotal === 0 && (
        <section className="mb-4 border-b border-[var(--line)] pb-4">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--accent)]">
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>내 급여 정보를 먼저 설정해 주세요 (0원 시작)</span>
          </div>
          <p className="app-help mt-1">
            근로계약서 연봉이나 직전 월급명세서를 넣으면 통상시급(1.0배)과 2026 간이세액표를
            자동으로 맞춰 드립니다.
          </p>
          <button id="btn-open-wizard-banner" type="button" onClick={onOpenWizard} className="ds-btn mt-3">
            급여산출기 시작하기
          </button>
        </section>
      )}

      {/* 맨 윗줄: 날짜 · 시급 (앱 헤더 대신) */}
      <div className="ds-topbar">
        <span className="ds-lbl ds-tnum">{dayLabel}</span>
        <span id="home-hourly-wage" className="ds-wage ds-tnum" aria-label={settings.hourlyWage > 0 ? `${showAfterTax ? '세후' : '세전'} 시급 ${hourlyWageLabel ?? formatWon(settings.hourlyWage)}` : undefined}>
          {settings.hourlyWage > 0 ? (
            <>시급 {hourlyWageLabel ?? formatWon(settings.hourlyWage)} <span className="ds-cap">{showAfterTax ? '세후' : '세전'}</span></>
          ) : (
            <span className="ds-cap">급여 미설정</span>
          )}
        </span>
      </div>

      {/* 상태 줄 */}
      <div className="ds-status mt-2">
        <div className="min-w-0">
          {activeSession ? (
            <><span className={`ds-acc ds-b ${tierClass}`}>{liveSnapshot?.isOnBreak ? '휴게 중' : '근무 중'}</span> <span className={`font-semibold ${tierClass}`}>· {liveSnapshot ? liveSnapshot.modeLabel.replace(' (1.0배)', '') : holidayLabel}</span></>
          ) : hasClockedOutToday ? (
            <><span className="ds-b">퇴근</span> <span className="ds-t2">· {holidayLabel}</span></>
          ) : (
            <><span className="ds-b">오늘 출근 전</span> <span className="ds-t2">· {holidayLabel}</span></>
          )}
        </div>
        <button
          id="btn-toggle-holiday"
          type="button"
          role="switch"
          aria-checked={currentHoliday}
          aria-pressed={currentHoliday}
          onClick={() => {
            if (activeSession) {
              onToggleActiveHoliday(!activeSession.isHoliday);
            } else {
              setIdleHoliday((v) => !v);
            }
          }}
          className="ds-holiday"
        >
          <span className="ds-holiday-pill">
            <span>휴일 근무</span>
            <span className="ds-holiday-track" aria-hidden="true">
              <span className="ds-holiday-thumb" />
            </span>
          </span>
        </button>
      </div>
      <div className="ds-cap ds-tnum mt-1 font-medium">
        {activeSession ? (
          <>
            <span className="ds-t2">출근 </span>
            <span className="font-bold text-[var(--text)]">
              {(() => { const recDate = todayLocalDateStr(activeSession.recognizedStartEpochMillis); return recDate < todayStr ? '어제 ' : recDate > todayStr ? '내일 ' : ''; })()}
              {formatTime(activeSession.recognizedStartEpochMillis)}
            </span>
            {liveShift && (
              <>
                <span className="ds-t2"> · 누적 </span>
                <span className={`font-bold ${tierClass}`}>{formatHours(liveShift.totalWorkedHours)}</span>
              </>
            )}
            {isNightNow && (
              <span className={`font-semibold ${tierClass}`}> · 야간 +{settings.nightAddMultiplier}배</span>
            )}
          </>
        ) : hasClockedOutToday && slipStart !== null && slipEnd !== null ? (
          <>출근 {formatTime(slipStart)} → 퇴근 {formatTime(slipEnd)} · {formatDurationKorean(pay.daily.totalWorkedHours)}</>
        ) : (
          <>
            정규 {String(settings.regularStartHour).padStart(2, '0')}:{String(settings.regularStartMinute).padStart(2, '0')} ·{' '}
            {settings.enableClockInSnap ? `${settings.clockInUnitMinutes}분 스냅 ON` : '실제 시각'}
          </>
        )}
      </div>

      {/* 금액 줄: 왼쪽 오늘 금액, 오른쪽 초당 금액 + 근무 시간 스택 */}
      {live && liveSnapshot && (
        <>
          <div className="ds-rowflex mt-4">
            <span className="ds-lbl">오늘 번 금액</span>
            <PayDisplayToggle idPrefix="btn-home-pay" showAfterTax={showAfterTax} onShowAfterTaxChange={onShowAfterTaxChange} />
          </div>
          <div ref={heroRowRef} className="ds-herorow">
            <div id="home-live-pay" className="ds-hero">
              {formatWonPlain(live.displayWon)}<span className="ds-u">원</span>
            </div>
            <div className="ds-ratebox">
              <div className={`ds-rate ${tierClass}`}>+{live.displayPerSec.toFixed(2)}원/초</div>
              <div className="ds-timer">{liveSnapshot.timerText}</div>
            </div>
          </div>
          {/* 세후: 채워진 부분을 실수령(에메랄드) + 공제(게이지 레드)로 나눈다 */}
          <div className="ds-bar mt-4" role="progressbar" aria-label="정규 근무 진행" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={gaugeFillPct}>
            <i style={{ width: `${gaugeDeduction.netFillPct}%` }} />
            {gaugeDeduction.show && <i className="ds-bar-ded" style={{ width: `${gaugeDeduction.deductionFillPct}%` }} />}
          </div>
          <div className="ds-rowflex ds-cap ds-tnum mt-2">
            {gaugeDeduction.show ? (
              <>
                <span>정규 {formatHours(getRegularHoursPerDay(settings))} · {gaugeFillPct}%</span>
                <span id="home-gauge-deduction" className="ds-ded">공제 −{formatWon(gaugeDeduction.deductionWon)}</span>
              </>
            ) : (
              <>
                <span>정규 {formatHours(getRegularHoursPerDay(settings))}</span>
                <span>{gaugeFillPct}%</span>
              </>
            )}
          </div>
        </>
      )}

      {/* 퇴근 후: 오늘 금액 (자정 넘김 퇴근 직후 당일 기록 0건이면 출근 전 UI 유지) */}
      {!activeSession && hasClockedOutToday && pay.daily.hasWork && (
        <>
          <div className="ds-rowflex mt-6">
            <span className="ds-lbl">오늘 번 금액</span>
            <PayDisplayToggle idPrefix="btn-home-pay" showAfterTax={showAfterTax} onShowAfterTaxChange={onShowAfterTaxChange} />
          </div>
          <div id="home-today-pay" className="ds-hero">
            {formatWonPlain(showAfterTax ? pay.daily.net : pay.daily.gross)}<span className="ds-u">원</span>
          </div>
        </>
      )}

      {/* 출근 시각 칩 5칸 (근무 중: 변경 / 출근 전: 빠른 지정 + 세전/세후 토글) */}
      {!(hasClockedOutToday && pay.daily.hasWork && !activeSession) && (
        <>
          <div className="ds-rowflex mt-4">
            <div className="ds-lbl">{activeSession ? '출근 시각 변경' : '출근 시각 빠른 지정'}</div>
            {!activeSession && (
              <PayDisplayToggle idPrefix="btn-home-pay" showAfterTax={showAfterTax} onShowAfterTaxChange={onShowAfterTaxChange} />
            )}
          </div>
          <div className="ds-chips mt-2">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                aria-pressed={activeRecLabel === p.label}
                onClick={() => onClockInWithPreset(p.hour, p.minute, currentHoliday, 0)}
                className="ds-chip"
              >
                {p.label}
                <small>{p.sub}</small>
              </button>
            ))}
            {(() => {
              const isCustomActive =
                activeRecLabel !== null && !PRESETS.some((p) => p.label === activeRecLabel);
              return (
                <button
                  id="btn-custom-start-time"
                  type="button"
                  aria-pressed={isCustomActive}
                  onClick={() => setShowCustomStartModal(true)}
                  className="ds-chip"
                >
                  {isCustomActive ? activeRecLabel : '직접'}
                  <small>새벽·야간</small>
                </button>
              );
            })()}
          </div>
        </>
      )}

      {/* 출근하기 / 퇴근하기 */}
      <div className={hasClockedOutToday && !activeSession ? 'mt-6' : 'mt-3'}>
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
          className={`ds-btn${activeSession ? ' ds-btn-stop' : ''}`}
        >
          {activeSession ? '퇴근하기' : `출근하기${settings.enableClockInSnap ? ` (${settings.clockInUnitMinutes}분 스냅)` : ''}`}
        </button>
      </div>
      {!activeSession && hasClockedOutToday && onOpenSlip && (
        <div className="mt-1">
          <button id="btn-open-slip" type="button" className="ds-btn2" onClick={onOpenSlip}>명세서 보기</button>
        </div>
      )}

      {/* 이번 주 누적 + 이번 주 OT */}
      <div className="ds-weekbox">
        <div className="ds-wkrow">
          <span className="ds-lbl">
            이번 주 누적
            {week.crossesPeriod && <span className="ds-cap block">(이전 정산분 포함)</span>}
          </span>
          <span id="home-week-pay" className="ds-wkamt">{formatWonPlain(weekWon)}<span className="ds-u">원</span></span>
          {activeSession && (
            <button type="button" className="ds-btn2 ds-cancel" onClick={() => setShowCancelModal(true)}>
              출근 취소
            </button>
          )}
        </div>
        <div id="weekly-overtime-card" className={`ds-otblk ${weeklyOtClass}`}>
          <div className="ds-otrow">
            <span className="ds-lbl">이번 주 OT</span>
            <span className="ds-otval">{formatHours(weeklyOtHours)} / {+weeklyOtLimit.toFixed(2)}h</span>
          </div>
          <div className="ds-otbar"><i style={{ width: `${weeklyOtPct}%` }} /></div>
          <div className="ds-otcap">
            <span>주 52h 기준 · 기본 {+weeklyBaseHours.toFixed(2)}h</span>
            <span className="ds-r">
              {weeklyOtOver > 0
                ? `OT 기준 ${formatHours(weeklyOtOver)} 초과`
                : `남은 OT ${formatHours(weeklyOtRemaining)}`}
            </span>
          </div>
        </div>
      </div>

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
            todayLocalDateStr(activeSession.recognizedStartEpochMillis) < todayStr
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
          key={`${clockOutPrompt.sessionStartMillis}:${clockOutPrompt.referenceMillis}`}
          referenceMillis={clockOutPrompt.referenceMillis}
          nowMillis={nowMillis}
          activeSession={activeSession}
          settings={settings}
          showAfterTax={showAfterTax}
          previewClockOut={pay.previewClockOut}
          onClose={() => setClockOutPrompt(null)}
          onConfirm={(endMillis) => {
            if (clockOutPrompt.geofenceExitMillis !== undefined) {
              const result = onGeofenceClockOut(clockOutPrompt.sessionStartMillis, clockOutPrompt.geofenceExitMillis, endMillis);
              if (result !== 'invalid') setClockOutPrompt(null);
            } else {
              if (onClockOut(endMillis)) setClockOutPrompt(null);
            }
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
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--bg)] p-5 ring-1 ring-white/10"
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
                : 'bg-[var(--surface)] text-slate-400 ring-1 ring-white/8'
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
                : 'bg-[var(--surface)] text-slate-400 ring-1 ring-white/8'
            }`}
          >
            어제 출근 (야간 교대)
          </button>
        </div>

        {/* 새벽 / 야간 원터치 칩 */}
        <div className="mt-3">
          <div className="mb-1.5 text-caption font-medium text-slate-400">새벽 · 야간 빠른 선택</div>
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
                      : 'bg-[var(--surface)] text-slate-200 ring-1 ring-white/8 hover:bg-slate-800'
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
          <label className="block text-caption font-medium text-slate-400">직접 시각 선택</label>
          <input
            type="time"
            value={timeStr}
            onChange={(e) => setTimeStr(e.target.value)}
            required
            className="mt-1 w-full rounded-xl bg-[var(--surface)] px-3 py-3 text-base font-bold tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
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
            : 'bg-[var(--surface)] text-slate-200 ring-1 ring-white/10 hover:bg-slate-800'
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
          <div className="mt-1 tabular-nums text-caption text-slate-300">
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

    const nowCheck = Date.now();
    let candidate = localDateTimeToMillis(refDateStr, h, m);
    // Near midnight allow choosing the prior evening, not a far future time.
    if (candidate > Math.max(referenceMillis, nowCheck) + 12 * 3600_000) {
      candidate = localDateTimeToMillis(addDays(refDateStr, -1), h, m);
    } else if (candidate > nowCheck && candidate <= nowCheck + 12 * 3600_000) {
      setCustomTimeError(true);
      return;
    }
    if (candidate > nowCheck || snapClockOutMillis(candidate, unit) < earliestEnd) {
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
      <div className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--bg)] p-5 ring-1 ring-white/10">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-base font-bold text-white">
              <Clock className="h-4 w-4 text-rose-400" />
              <span>퇴근 했나요?</span>
            </div>
            <p className="mt-0.5 tabular-nums text-caption text-slate-400">
              현재 {formatTime(referenceMillis)} · 설정 범위 {range}분 ({unit}분 단위)
            </p>
            <p className="mt-1 text-caption text-slate-300">선택한 시각을 {unit}분 단위로 내림해 금액을 확정해요.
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
              <div className="mb-1.5 flex items-center justify-between text-caption">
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
              className="flex w-full items-center justify-between rounded-xl bg-[var(--surface)] px-3.5 py-2.5 text-xs font-semibold text-slate-200 ring-1 ring-white/10 hover:bg-slate-800 disabled:opacity-35"
            >
              <span>현재 시각 내림 저장</span>
              <span className="tabular-nums font-bold text-sky-300">
                {formatTime(latestEnd)}
              </span>
            </button>

            {/* 직접 시각 입력 */}
            <form onSubmit={handleCustomSubmit} className="space-y-2">
              <label className="block text-caption font-medium text-slate-400">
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
                  className="flex-1 rounded-xl bg-[var(--surface)] px-3 py-2.5 text-sm font-bold tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-400"
                >
                  저장
                </button>
              </div>
              {customTimeError && (
                <p role="alert" className="text-caption text-rose-300">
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

