import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDays,
  calculateDailySummary,
  calculateLiveEarnings,
  calculatePeriodSummary,
  calculateShift,
  calculateWeeklySummary,
  getBillingPeriod,
  isNightHour,
  isWeekend,
  parseLocalDate,
  todayLocalDateStr,
} from '../domain/calculator';
import {
  formatDateKorean,
  formatHours,
  formatPeriodLabel,
  formatTime,
  formatWon,
} from '../domain/formatters';
import {
  type ActiveSession,
  type PeriodAdjustment,
  type SalarySettings,
  type WorkRecord,
  getFixedBaseTotal,
} from '../domain/models';
import { generateId } from '../storage/stateStore';
import { ConfirmModal, MoneyInput, ToggleSwitch } from './FormControls';

type PayTab = 'weekly' | 'monthly';

interface HomeViewProps {
  settings: SalarySettings;
  records: WorkRecord[];
  adjustments: PeriodAdjustment[];
  activeSession: ActiveSession | null;
  onClockIn: (isHoliday: boolean) => void;
  onClockInWithPreset: (hour: number, minute: number, isHoliday: boolean) => void;
  onClockOut: () => void;
  onCancelActiveSession: () => void;
  onToggleActiveHoliday: (isHoliday: boolean) => void;
  onAddAdjustment: (adj: PeriodAdjustment) => void;
  onDeleteAdjustment: (id: string) => void;
  onOpenWizard: () => void;
}

const PRESETS = [
  { label: '06:30', sub: '조출 2h', hour: 6, minute: 30 },
  { label: '07:00', sub: '조출 1.5h', hour: 7, minute: 0 },
  { label: '07:30', sub: '조출 1h', hour: 7, minute: 30 },
  { label: '08:30', sub: '정규', hour: 8, minute: 30 },
] as const;

export function HomeView({
  settings,
  records,
  adjustments,
  activeSession,
  onClockIn,
  onClockInWithPreset,
  onClockOut,
  onCancelActiveSession,
  onToggleActiveHoliday,
  onAddAdjustment,
  onDeleteAdjustment,
  onOpenWizard,
}: HomeViewProps) {
  const [payTab, setPayTab] = useState<PayTab>('monthly');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [weekOffset, setWeekOffset] = useState(0);
  const [nowMillis, setNowMillis] = useState(() => Date.now());
  const [idleHoliday, setIdleHoliday] = useState(() => isWeekend(todayLocalDateStr()));
  const [showDetails, setShowDetails] = useState(false);
  const [showAdjModal, setShowAdjModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);

  // 근무 중 1초마다, 퇴근 상태에서는 30초마다 시계 갱신
  useEffect(() => {
    setNowMillis(Date.now());
    const intervalMs = activeSession ? 1000 : 30_000;
    const id = window.setInterval(() => {
      setNowMillis(Date.now());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const todayStr = todayLocalDateStr(nowMillis);
  const nowDate = new Date(nowMillis);
  const isNightNow = isNightHour(nowDate.getHours(), settings);

  const period = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, periodOffset),
    [todayStr, settings.periodStartDay, periodOffset],
  );
  const prevPeriod = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, -1),
    [todayStr, settings.periodStartDay],
  );
  const currentPeriod = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, 0),
    [todayStr, settings.periodStartDay],
  );

  const liveSnapshot = useMemo(() => {
    if (!activeSession) return null;
    return calculateLiveEarnings(
      activeSession.recognizedStartEpochMillis,
      nowMillis,
      activeSession.isHoliday,
      settings,
    );
  }, [activeSession, nowMillis, settings]);

  const liveShift = useMemo(() => {
    if (!activeSession || nowMillis <= activeSession.recognizedStartEpochMillis) return null;
    return calculateShift(
      activeSession.recognizedStartEpochMillis,
      nowMillis,
      activeSession.isHoliday,
      settings.defaultBreakMinutes,
      settings,
    );
  }, [activeSession, nowMillis, settings]);

  const summaryOpts = useMemo(
    () => ({
      activeStartMillis: activeSession?.recognizedStartEpochMillis ?? null,
      activeIsHoliday: activeSession?.isHoliday ?? false,
      nowMillis,
      adjustments,
    }),
    [activeSession, nowMillis, adjustments],
  );

  const dailySummary = useMemo(
    () => calculateDailySummary(todayStr, records, settings, summaryOpts),
    [todayStr, records, settings, summaryOpts],
  );

  const selectedWeekRef = useMemo(
    () => addDays(todayStr, weekOffset * 7),
    [todayStr, weekOffset],
  );
  const weeklySummary = useMemo(
    () => calculateWeeklySummary(selectedWeekRef, records, settings, summaryOpts),
    [selectedWeekRef, records, settings, summaryOpts],
  );
  const prevWeekSummary = useMemo(
    () => calculateWeeklySummary(addDays(todayStr, -7), records, settings, summaryOpts),
    [todayStr, records, settings, summaryOpts],
  );
  const currentWeekSummary = useMemo(
    () => calculateWeeklySummary(todayStr, records, settings, summaryOpts),
    [todayStr, records, settings, summaryOpts],
  );

  const periodSummary = useMemo(
    () => calculatePeriodSummary(records, period, settings, summaryOpts),
    [records, period, settings, summaryOpts],
  );

  // 정산 기간(16~15) 동안 실제 출근해서 지금까지 쌓인 실시간 누적 급여 (0원부터 시작, 근무 중 1초마다 상승)
  const periodAccrued = useMemo(() => {
    const dayBaseUnit = Math.round(settings.hourlyWage * settings.regularHoursPerDay);
    const weekdayDates = new Set<string>();
    let completedExtra = 0;

    for (const r of records) {
      const d = todayLocalDateStr(r.recognizedStartEpochMillis);
      if (d < period.startDate || d > period.endDate) continue;
      const b = calculateShift(
        r.recognizedStartEpochMillis,
        r.endEpochMillis,
        r.isHoliday,
        r.breakMinutes,
        settings,
      );
      if (b.regularHours > 0) weekdayDates.add(d);
      completedExtra += b.totalExtraPay;
    }

    let baseAccrued = weekdayDates.size * dayBaseUnit;
    let extraAccrued = completedExtra;

    if (activeSession && liveSnapshot && !liveSnapshot.isPendingStart) {
      const activeDate = todayLocalDateStr(activeSession.recognizedStartEpochMillis);
      if (activeDate >= period.startDate && activeDate <= period.endDate) {
        if (!weekdayDates.has(activeDate)) {
          baseAccrued += liveSnapshot.baseAccrued;
        }
        extraAccrued += liveSnapshot.extraAccrued;
      }
    }

    const total = baseAccrued + extraAccrued + periodSummary.bonusAndExtraAllowance;
    return {
      baseAccrued,
      extraAccrued,
      bonus: periodSummary.bonusAndExtraAllowance,
      total,
    };
  }, [records, period, settings, activeSession, liveSnapshot, periodSummary.bonusAndExtraAllowance]);

  const periodAdjustments = useMemo(
    () => adjustments.filter((a) => a.periodKey === period.key),
    [adjustments, period.key],
  );

  const fixedBaseTotal = getFixedBaseTotal(settings);
  const currentHoliday = activeSession ? activeSession.isHoliday : idleHoliday;
  const activeRecLabel = activeSession ? formatTime(activeSession.recognizedStartEpochMillis) : null;

  const netRatioPct =
    periodSummary.grossPay > 0
      ? Math.min(100, Math.max(0, Math.round((periodSummary.netPay / periodSummary.grossPay) * 100)))
      : 0;
  const dedRatioPct = periodSummary.grossPay > 0 ? 100 - netRatioPct : 0;

  const handleQuickBonus = (ratio: number, label: string) => {
    if (fixedBaseTotal <= 0) {
      onOpenWizard();
      return;
    }
    onAddAdjustment({
      id: generateId(),
      periodKey: period.key,
      label,
      amount: Math.round(fixedBaseTotal * ratio),
      isTaxable: true,
    });
  };

  return (
    <div className="space-y-3.5">
      {/* 최초 실행 (0원 상태) 안내 배너 */}
      {!settings.isConfigured && fixedBaseTotal === 0 && (
        <section className="rounded-2xl bg-[#0e2230] p-3.5 ring-1 ring-sky-400/35">
          <div className="flex items-center gap-1.5 text-sm font-bold text-sky-300">
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>내 급여 정보를 먼저 설정해 주세요 (0원 시작)</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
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

      {/* 최상단 메인 카드: 오늘 출퇴근 + 실시간 일 급여 (압축 레이아웃) */}
      <section className="rounded-2xl bg-[#111827] p-4 shadow-lg ring-1 ring-white/8">
        {/* 상단 1줄: 상태/시각 + 우측 컴팩트 휴일 토글 & 야간 칩 */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  activeSession ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span
                className={`text-sm font-bold ${
                  activeSession ? 'text-emerald-400' : 'text-white'
                }`}
              >
                {activeSession ? '근무 중' : '오늘 출근 전'}
              </span>
              <span className="tabular-nums text-xs font-semibold text-sky-400">
                {formatTime(nowMillis)}
              </span>
              <span className="text-[11px] text-slate-400">{formatDateKorean(todayStr)}</span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
              {activeSession ? (
                <span>
                  인정 {formatTime(activeSession.recognizedStartEpochMillis)} (실제{' '}
                  {formatTime(activeSession.rawStartEpochMillis)})
                  {liveShift ? ` · 누적 ${formatHours(liveShift.totalWorkedHours)}` : ''}
                </span>
              ) : (
                <span>
                  정규 {String(settings.regularStartHour).padStart(2, '0')}:
                  {String(settings.regularStartMinute).padStart(2, '0')} ·{' '}
                  {settings.enableClockInSnap ? '자동 스냅 ON' : '실제 시각'}
                </span>
              )}
            </div>
          </div>

          {/* 컴팩트 휴일 토글 칩 */}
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
            className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
              currentHoliday
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
                : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/8 hover:text-slate-200'
            }`}
          >
            {currentHoliday ? '휴일 ON' : '평일'}
          </button>
        </div>

        {/* 오늘 실시간 일 급여 티커 (근무 중) OR 오늘 완료된 일 급여 요약 (퇴근 후) */}
        {activeSession && liveSnapshot ? (
          <div className="mt-3 rounded-xl bg-[#0b1120] p-3.5 ring-1 ring-white/8">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-emerald-400">{liveSnapshot.modeLabel}</span>
              <span className="tabular-nums font-mono text-slate-300">
                {liveSnapshot.timerText}
              </span>
            </div>

            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div className="tabular-nums text-3xl font-extrabold tracking-tight text-white">
                {formatWon(liveSnapshot.totalLiveWon)}
              </div>
              <div className="tabular-nums text-xs font-semibold text-emerald-400">
                +{liveSnapshot.perSecRate.toFixed(2)}원/초
              </div>
            </div>

            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
              <span>
                정규 {formatWon(liveSnapshot.baseAccrued)} + 수당{' '}
                {formatWon(liveSnapshot.extraAccrued)}
              </span>
              <span>
                정규 {settings.regularHoursPerDay}h {Math.round(liveSnapshot.progressFraction * 100)}
                %
              </span>
            </div>

            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${Math.round(liveSnapshot.progressFraction * 100)}%` }}
              />
            </div>
          </div>
        ) : dailySummary.hasWork ? (
          <div className="mt-3 rounded-xl bg-[#0b1120] px-3.5 py-3 ring-1 ring-white/8">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>오늘 일 급여 (퇴근 정산)</span>
              <span className="tabular-nums">실근무 {formatHours(dailySummary.totalWorkedHours)}</span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="tabular-nums text-2xl font-extrabold text-white">
                {formatWon(dailySummary.totalDailyPay)}
              </span>
              <span className="tabular-nums text-[11px] text-slate-400">
                기본 {formatWon(dailySummary.dailyBasePay)} + 수당{' '}
                <strong className="text-emerald-400">{formatWon(dailySummary.extraPay)}</strong>
              </span>
            </div>
          </div>
        ) : null}

        {/* 조출 / 정규 빠른 출근 프리셋 + 야간 상태 미니 칩 */}
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">
              {activeSession ? '인정 시각 변경' : '빠른 출근 프리셋'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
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

          <div className="grid grid-cols-4 gap-1.5">
            {PRESETS.map((p) => {
              const isSelected = activeRecLabel === p.label;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onClockInWithPreset(p.hour, p.minute, currentHoliday)}
                  className={`rounded-xl py-1.5 text-center transition active:scale-[0.98] ${
                    isSelected
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/70'
                      : 'bg-[#0b1120] text-slate-200 ring-1 ring-white/8 hover:bg-slate-800'
                  }`}
                >
                  <div className="tabular-nums text-xs font-bold">{p.label}</div>
                  <div
                    className={`text-[10px] ${isSelected ? 'text-sky-300' : 'text-slate-400'}`}
                  >
                    {p.sub}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 원터치 출근하기 / 퇴근하기 버튼 (+ 출근 취소) */}
        <div className="mt-3 flex gap-2">
          <button
            id="btn-clock-toggle"
            type="button"
            onClick={() => (activeSession ? onClockOut() : onClockIn(idleHoliday))}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition active:scale-[0.99] ${
              activeSession
                ? 'bg-rose-500 text-white hover:bg-rose-400'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            }`}
          >
            {activeSession ? (
              <>
                <Square className="h-4 w-4 fill-current" />
                <span>퇴근하기 (기록 저장)</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>출근하기{settings.enableClockInSnap ? ' (자동 스냅)' : ''}</span>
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

      {/* 2단 누적 정산 탭: [주 급여] | [월 급여] (일 급여는 상단 메인 카드에 통합) */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#111827] p-1 ring-1 ring-white/6">
        {(
          [
            ['weekly', '주 급여'],
            ['monthly', '월 급여'],
          ] as [PayTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            id={`tab-pay-${key}`}
            type="button"
            onClick={() => setPayTab(key)}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              payTab === key
                ? 'bg-slate-100 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 주 급여 뷰 */}
      {payTab === 'weekly' && (
        <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
          <div className="mb-3 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setWeekOffset(0)}
              className={`rounded-xl px-2.5 py-2 text-left transition ${
                weekOffset === 0
                  ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/60'
                  : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/6 hover:text-slate-200'
              }`}
            >
              <div className="text-[11px] font-bold">이번 주 (실시간 누적)</div>
              <div className="mt-0.5 tabular-nums text-[10px] opacity-80">
                {currentWeekSummary.weekStart.slice(5)} ~ {currentWeekSummary.weekEnd.slice(5)}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset(-1)}
              className={`rounded-xl px-2.5 py-2 text-left transition ${
                weekOffset === -1
                  ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/60'
                  : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/6 hover:text-slate-200'
              }`}
            >
              <div className="text-[11px] font-bold">지난주 (마감)</div>
              <div className="mt-0.5 tabular-nums text-[10px] opacity-80">
                {prevWeekSummary.weekStart.slice(5)} ~ {prevWeekSummary.weekEnd.slice(5)}
              </div>
            </button>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="이전 주"
              onClick={() => setWeekOffset((w) => w - 1)}
              className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset(0)}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-200"
            >
              <Calendar className="h-3.5 w-3.5 text-sky-400" />
              <span className="tabular-nums">
                {formatPeriodLabel(weeklySummary.weekStart, weeklySummary.weekEnd)}
              </span>
            </button>
            <button
              type="button"
              aria-label="다음 주"
              onClick={() => setWeekOffset((w) => w + 1)}
              className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3.5">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
              <span className={weekOffset === 0 ? 'font-medium text-emerald-300' : ''}>
                {weekOffset < 0
                  ? '지난주 마감 주급 합계'
                  : weekOffset === 0
                    ? '이번 주 실시간 쌓인 주급'
                    : '예정 주급'}
              </span>
              <span>근무 {weeklySummary.workDays}일</span>
            </div>
            <div className="mt-1 tabular-nums text-3xl font-extrabold text-white">
              {formatWon(weeklySummary.totalWeeklyPay)}
            </div>
            {weekOffset === -1 && weeklySummary.workDays === 0 && (
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>지난주 근무 기록이 없습니다.</span>
                <button
                  type="button"
                  onClick={() => setWeekOffset(0)}
                  className="font-semibold text-emerald-400 underline"
                >
                  이번 주 보기
                </button>
              </div>
            )}
          </div>

          <div className="mt-3.5 space-y-2 border-t border-white/8 pt-3 text-xs">
            <SummaryLine
              label="주 기본급 (A안 합산)"
              value={formatWon(weeklySummary.weeklyBasePay)}
            />
            <SummaryLine
              label="주 연장 · 휴일 · 야간 수당"
              value={formatWon(weeklySummary.weeklyExtraPay)}
              valueClass="text-emerald-400"
            />
            <SummaryLine
              label="주 총 근무 시간"
              value={formatHours(weeklySummary.totalWorkedHours)}
            />
            <SummaryLine
              label="연장 · 휴일 · 야간 시간"
              value={formatHours(weeklySummary.totalOvertimeAndHolidayHours)}
              muted
            />
          </div>
        </section>
      )}

      {/* 월 급여 뷰 */}
      {payTab === 'monthly' && (
        <div className="space-y-3.5">
          <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
            <div className="mb-3 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPeriodOffset(0)}
                className={`rounded-xl px-2.5 py-2 text-left transition ${
                  periodOffset === 0
                    ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/60'
                    : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/6 hover:text-slate-200'
                }`}
              >
                <div className="text-[11px] font-bold">이번 달 (실시간 누적)</div>
                <div className="mt-0.5 tabular-nums text-[10px] opacity-80">
                  {currentPeriod.startDate.slice(5)} ~ {currentPeriod.endDate.slice(5)}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setPeriodOffset(-1)}
                className={`rounded-xl px-2.5 py-2 text-left transition ${
                  periodOffset === -1
                    ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/60'
                    : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/6 hover:text-slate-200'
                }`}
              >
                <div className="text-[11px] font-bold">전달 (마감)</div>
                <div className="mt-0.5 tabular-nums text-[10px] opacity-80">
                  {prevPeriod.startDate.slice(5)} ~ {prevPeriod.endDate.slice(5)}
                </div>
              </button>
            </div>

            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="이전 정산 기간"
                onClick={() => setPeriodOffset((o) => o - 1)}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPeriodOffset(0)}
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-200"
              >
                <Calendar className="h-3.5 w-3.5 text-sky-400" />
                <span className="tabular-nums">
                  {formatPeriodLabel(period.startDate, period.endDate)}
                </span>
              </button>
              <button
                type="button"
                aria-label="다음 정산 기간"
                onClick={() => setPeriodOffset((o) => o + 1)}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* 정산 기간(16~15) 일 누적 합산 (0원부터 실시간 상승 → 다음 16일 전달 자동 이월) */}
            <div className="mt-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-emerald-300">
                  {periodOffset === 0
                    ? `${settings.periodStartDay}~${period.endDate.slice(8)} 일 누적 합산 (세전)`
                    : '해당 기간 일 누적 합산 (세전)'}
                </span>
                <span className="tabular-nums text-[11px] text-slate-400">
                  근무 {periodSummary.workDays}일 · {formatHours(periodSummary.totalWorkedHours)}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <div className="tabular-nums text-3xl font-extrabold tracking-tight text-white">
                  {formatWon(periodAccrued.total)}
                </div>
                {periodOffset === 0 && (
                  <span className="shrink-0 rounded-md bg-slate-800/90 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-300">
                    {(() => {
                      const diffDays = Math.max(
                        0,
                        Math.round(
                          (parseLocalDate(period.endDate).getTime() -
                            parseLocalDate(todayStr).getTime()) /
                            86_400_000,
                        ),
                      );
                      return diffDays === 0
                        ? `오늘 마감 · 내일 이월`
                        : `마감 D-${diffDays} · ${settings.periodStartDay}일 이월`;
                    })()}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400 tabular-nums">
                <span>누적 기본 {formatWon(periodAccrued.baseAccrued)}</span>
                <span>+ 수당 {formatWon(periodAccrued.extraAccrued)}</span>
                {periodAccrued.bonus > 0 && (
                  <span className="text-amber-300">+ 상여 {formatWon(periodAccrued.bonus)}</span>
                )}
              </div>
            </div>

            {/* 월급날 예상 실수령 + 실수령/공제 비율 바 */}
            <div className="mt-3.5 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/6">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">
                  {periodOffset < 0 ? '월 명세서 정산 실수령 (세후)' : '월급날 예상 실수령 (세후)'}
                </span>
                <span className="tabular-nums text-base font-extrabold text-sky-300">
                  {formatWon(periodSummary.netPay)}
                </span>
              </div>

              {periodSummary.grossPay > 0 && (
                <div className="mt-2">
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${netRatioPct}%` }}
                    />
                    <div
                      className="h-full bg-rose-500/80 transition-all duration-300"
                      style={{ width: `${dedRatioPct}%` }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
                    <span>실수령 {netRatioPct}%</span>
                    <span>공제 {dedRatioPct}%</span>
                  </div>
                </div>
              )}

              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-white/6 pt-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">지급 총액</span>
                  <span className="tabular-nums font-bold text-emerald-400">
                    {formatWon(periodSummary.grossPay)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">공제 총액</span>
                  <span className="tabular-nums font-bold text-rose-400">
                    {periodSummary.totalDeduction > 0
                      ? `-${formatWon(periodSummary.totalDeduction)}`
                      : '0원'}
                  </span>
                </div>
              </div>
            </div>

            {/* 지급·공제 세부 명세서 아코디언 토글 */}
            <button
              id="btn-toggle-payslip-details"
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="mt-3 flex w-full items-center justify-between rounded-xl bg-slate-800/60 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-800"
            >
              <span>지급 · 공제 세부 명세서 {showDetails ? '접기' : '펼치기'}</span>
              {showDetails ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {showDetails && (
              <div className="mt-3 border-t border-white/8 pt-3">
                <h3 className="text-xs font-bold text-slate-200">지급 내역</h3>
                <div className="mt-2 space-y-1.5 text-xs">
                  <SummaryLine label="기준급" value={formatWon(periodSummary.baseSalary)} />
                  {periodSummary.preservationAllowance > 0 && (
                    <SummaryLine
                      label="보전수당"
                      value={formatWon(periodSummary.preservationAllowance)}
                    />
                  )}
                  <SummaryLine
                    label={`연장수당 (${formatHours(periodSummary.earlyOvertimeHours + periodSummary.weekdayOvertimeHours)})`}
                    value={formatWon(periodSummary.overtimePay)}
                    valueClass="text-emerald-400"
                  />
                  <SummaryLine
                    label={`휴일·야간수당 (휴일 ${formatHours(periodSummary.holidayHours + periodSummary.holidayOvertimeHours)} / 야간 ${formatHours(periodSummary.nightHolidayHours)})`}
                    value={formatWon(periodSummary.holidayAndNightPay)}
                    valueClass="text-emerald-400"
                  />
                  {periodSummary.bonusAndExtraAllowance > 0 && (
                    <SummaryLine
                      label="기간 상여 · 기타 수당"
                      value={formatWon(periodSummary.bonusAndExtraAllowance)}
                      valueClass="text-amber-300"
                    />
                  )}
                </div>

                <div className="my-3 border-t border-white/8" />

                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-200">공제 내역</h3>
                  <span className="text-[10px] text-slate-400">
                    {settings.useSimplifiedTaxTable
                      ? `2026 간이세액표 ${settings.taxWithholdingPercent}%`
                      : `고정세율 ${(settings.incomeTaxRate * 100).toFixed(2)}%`}
                  </span>
                </div>
                <div className="mt-2 space-y-1.5 text-xs">
                  <SummaryLine label="근로소득세" value={formatWon(periodSummary.incomeTax)} />
                  <SummaryLine
                    label="지방소득세 (10%)"
                    value={formatWon(periodSummary.localIncomeTax)}
                  />
                  <SummaryLine
                    label="건강보험료"
                    value={formatWon(periodSummary.healthInsuranceBase)}
                  />
                  <SummaryLine
                    label="장기요양보험료"
                    value={formatWon(periodSummary.healthInsuranceLongTerm)}
                  />
                  <SummaryLine label="국민연금" value={formatWon(periodSummary.nationalPension)} />
                  <SummaryLine
                    label={`고용보험 (${(settings.employmentInsuranceRate * 100).toFixed(2)}%)`}
                    value={formatWon(periodSummary.employmentInsurance)}
                  />
                  {periodSummary.unionFee > 0 && (
                    <SummaryLine label="회비 · 고정공제" value={formatWon(periodSummary.unionFee)} />
                  )}
                  {periodSummary.extraDeduction > 0 && (
                    <SummaryLine
                      label="기간 기타 공제"
                      value={formatWon(periodSummary.extraDeduction)}
                      valueClass="text-rose-400"
                    />
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 정산 기간별 상여 · 기타 수당/공제 */}
          <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-100">기간 상여 · 기타 수당/공제</h2>
              <button
                id="btn-add-adjustment"
                type="button"
                onClick={() => setShowAdjModal(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>직접 추가</span>
              </button>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickBonus(0.5, '명절 상여 (+0.5개월)')}
                className="rounded-xl bg-slate-800/90 px-3 py-2 text-xs font-semibold text-amber-300 transition hover:bg-slate-800"
              >
                +0.5개월 상여
              </button>
              <button
                type="button"
                onClick={() => handleQuickBonus(1.0, '정기 상여 (+1.0개월)')}
                className="rounded-xl bg-slate-800/90 px-3 py-2 text-xs font-semibold text-amber-300 transition hover:bg-slate-800"
              >
                +1.0개월 상여
              </button>
            </div>

            {periodAdjustments.length > 0 && (
              <ul className="mt-3 space-y-2 border-t border-white/8 pt-3">
                {periodAdjustments.map((adj) => (
                  <li
                    key={adj.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#0b1120] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-200">{adj.label}</div>
                      <div className="text-[10px] text-slate-400">
                        {adj.amount >= 0
                          ? adj.isTaxable
                            ? '과세 수당'
                            : '비과세 수당'
                          : '기타 공제'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`tabular-nums font-bold ${
                          adj.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {adj.amount >= 0 ? '+' : ''}
                        {formatWon(adj.amount)}
                      </span>
                      <button
                        type="button"
                        aria-label="항목 삭제"
                        onClick={() => onDeleteAdjustment(adj.id)}
                        className="rounded-md p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {showAdjModal && (
        <AddAdjustmentModal
          periodKey={period.key}
          onClose={() => setShowAdjModal(false)}
          onSave={(adj) => {
            onAddAdjustment(adj);
            setShowAdjModal(false);
          }}
        />
      )}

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
    </div>
  );
}

function SummaryLine({
  label,
  value,
  valueClass = 'text-slate-100',
  muted = false,
}: {
  label: string;
  value: string;
  valueClass?: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={muted ? 'text-slate-500' : 'text-slate-400'}>{label}</span>
      <span className={`tabular-nums font-semibold ${muted ? 'text-slate-300' : valueClass}`}>
        {value}
      </span>
    </div>
  );
}

function AddAdjustmentModal({
  periodKey,
  onClose,
  onSave,
}: {
  periodKey: string;
  onClose: () => void;
  onSave: (adj: PeriodAdjustment) => void;
}) {
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState(0);
  const [kind, setKind] = useState<'allowance' | 'deduction'>('allowance');
  const [isTaxable, setIsTaxable] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) return;
    onSave({
      id: generateId(),
      periodKey,
      label: label.trim() || (kind === 'allowance' ? '기타 수당' : '기타 공제'),
      amount: kind === 'allowance' ? amount : -amount,
      isTaxable: kind === 'allowance' ? isTaxable : false,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
      <form
        onSubmit={handleSubmit}
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">기간 상여 · 수당 / 공제 추가</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setKind('allowance')}
            className={`rounded-xl py-2.5 text-xs font-bold ${
              kind === 'allowance'
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            + 상여 / 수당
          </button>
          <button
            type="button"
            onClick={() => setKind('deduction')}
            className={`rounded-xl py-2.5 text-xs font-bold ${
              kind === 'deduction'
                ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/50'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            - 기타 공제
          </button>
        </div>

        <div className="mt-3 space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-400">항목명</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={kind === 'allowance' ? '예: 성과급, 식대 보조' : '예: 경조사비, 사우회비'}
              className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
            />
          </div>
          <MoneyInput label="금액 (원)" value={amount} onChange={setAmount} />
          {kind === 'allowance' && (
            <ToggleSwitch
              label="과세 소득 포함"
              description="소득세 · 고용보험 계산에 반영"
              checked={isTaxable}
              onChange={setIsTaxable}
            />
          )}
        </div>

        <button
          type="submit"
          disabled={amount <= 0}
          className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
        >
          항목 저장
        </button>
      </form>
    </div>
  );
}
