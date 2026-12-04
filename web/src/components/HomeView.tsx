import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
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
  calculateDailySummary,
  calculateLiveEarnings,
  calculatePeriodSummary,
  calculateShift,
  computeClockOutOptions,
  floorToTen,
  getBillingPeriod,
  isNightHour,
  isWeekend,
  localDateTimeToMillis,
  parseLocalDate,
  todayLocalDateStr,
} from '../domain/calculator';
import {
  formatDurationKorean,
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

export interface ClockOutPromptRequest {
  sessionStartMillis?: number;
  referenceMillis?: number;
}

interface HomeViewProps {
  settings: SalarySettings;
  records: WorkRecord[];
  adjustments: PeriodAdjustment[];
  activeSession: ActiveSession | null;
  clockOutRequest: ClockOutPromptRequest | null;
  onClockOutRequestHandled: () => void;
  onClockIn: (isHoliday: boolean) => void;
  onClockInWithPreset: (hour: number, minute: number, isHoliday: boolean, dayOffset?: number) => void;
  onClockOut: (endEpochMillis?: number) => void;
  onCancelActiveSession: () => void;
  onToggleActiveHoliday: (isHoliday: boolean) => void;
  onAddAdjustment: (adj: PeriodAdjustment) => void;
  onDeleteAdjustment: (id: string) => void;
  onOpenWizard: () => void;
}

const PRESETS = [
  { label: '06:30', sub: '이른 출근', hour: 6, minute: 30 },
  { label: '07:00', sub: '이른 출근', hour: 7, minute: 0 },
  { label: '07:30', sub: '이른 출근', hour: 7, minute: 30 },
  { label: '08:30', sub: '정규', hour: 8, minute: 30 },
] as const;

export function HomeView({
  settings,
  records,
  adjustments,
  activeSession,
  clockOutRequest,
  onClockOutRequestHandled,
  onClockIn,
  onClockInWithPreset,
  onClockOut,
  onCancelActiveSession,
  onToggleActiveHoliday,
  onAddAdjustment,
  onDeleteAdjustment,
  onOpenWizard,
}: HomeViewProps) {
  const [periodOffset, setPeriodOffset] = useState(0);
  const [nowMillis, setNowMillis] = useState(() => Date.now());
  const [idleHoliday, setIdleHoliday] = useState(() => isWeekend(todayLocalDateStr()));
  const [showDetails, setShowDetails] = useState(false);
  const [showAdjModal, setShowAdjModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showCustomStartModal, setShowCustomStartModal] = useState(false);
  const [clockOutPrompt, setClockOutPrompt] = useState<{
    referenceMillis: number;
    sessionStartMillis: number;
  } | null>(null);
  const [tickerAfterTax, setTickerAfterTax] = useState(true);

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

  // 근무 중 1초마다, 퇴근 상태에서는 15초마다 시계 갱신
  useEffect(() => {
    setNowMillis(Date.now());
    const intervalMs = activeSession ? 1000 : 15_000;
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

  const periodSummary = useMemo(
    () => calculatePeriodSummary(records, period, settings, summaryOpts),
    [records, period, settings, summaryOpts],
  );

  // 정산 기간(16~15) 실제 누적 급여 + 누적액 비례 세금/4대보험 공제 (월급날 고정 예상액 제거)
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
    let liveCarry = 0;

    if (activeSession && liveSnapshot && !liveSnapshot.isPendingStart) {
      const activeDate = todayLocalDateStr(activeSession.recognizedStartEpochMillis);
      if (activeDate >= period.startDate && activeDate <= period.endDate) {
        if (!weekdayDates.has(activeDate)) {
          baseAccrued += liveSnapshot.baseAccrued;
          liveCarry =
            liveSnapshot.totalLiveWon - (liveSnapshot.baseAccrued + liveSnapshot.extraAccrued);
        }
        extraAccrued += liveSnapshot.extraAccrued;
      }
    }

    const gross = baseAccrued + extraAccrued + liveCarry + periodSummary.bonusAndExtraAllowance;
    const refGross = Math.max(periodSummary.grossPay, gross);
    const ratio = refGross > 0 && gross > 0 ? Math.min(1, gross / refGross) : 0;

    const incomeTax = floorToTen(periodSummary.incomeTax * ratio);
    const localIncomeTax = floorToTen(incomeTax * 0.1);
    const healthBase = floorToTen(periodSummary.healthInsuranceBase * ratio);
    const healthLtc = floorToTen(periodSummary.healthInsuranceLongTerm * ratio);
    const nationalPension = floorToTen(periodSummary.nationalPension * ratio);
    const employmentInsurance = floorToTen(gross * settings.employmentInsuranceRate);
    const unionFee = floorToTen(periodSummary.unionFee * ratio);
    const extraDeduction = periodSummary.extraDeduction;

    const totalDeduction =
      gross > 0
        ? incomeTax +
          localIncomeTax +
          healthBase +
          healthLtc +
          nationalPension +
          employmentInsurance +
          unionFee +
          extraDeduction
        : extraDeduction;

    const netPay = Math.max(0, gross - totalDeduction);

    return {
      baseAccrued,
      extraAccrued,
      bonus: periodSummary.bonusAndExtraAllowance,
      gross,
      incomeTax,
      localIncomeTax,
      healthBase,
      healthLtc,
      nationalPension,
      employmentInsurance,
      unionFee,
      extraDeduction,
      totalDeduction,
      netPay,
    };
  }, [records, period, settings, activeSession, liveSnapshot, periodSummary]);

  const periodAdjustments = useMemo(
    () => adjustments.filter((a) => a.periodKey === period.key),
    [adjustments, period.key],
  );

  const fixedBaseTotal = getFixedBaseTotal(settings);
  const currentHoliday = activeSession ? activeSession.isHoliday : idleHoliday;
  const activeRecLabel = activeSession ? formatTime(activeSession.recognizedStartEpochMillis) : null;

  const netRatioPct =
    periodAccrued.gross > 0
      ? Math.min(100, Math.max(0, Math.round((periodAccrued.netPay / periodAccrued.gross) * 100)))
      : 0;
  const dedRatioPct = periodAccrued.gross > 0 ? 100 - netRatioPct : 0;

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
                  인정 출근{' '}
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
          const regularDed = Math.max(0, periodSummary.totalDeduction - periodSummary.extraDeduction);
          const effectiveTaxRate =
            periodSummary.grossPay > 0
              ? Math.min(0.6, Math.max(0, regularDed / periodSummary.grossPay))
              : 0;
          const netFactor = 1 - effectiveTaxRate;

          if (activeSession && liveSnapshot) {
            const liveGross = liveSnapshot.totalLiveWon;
            const liveNet = Math.floor(liveGross * netFactor);
            const liveTax = Math.max(0, liveGross - liveNet);
            const displayWon = tickerAfterTax ? liveNet : liveGross;
            const displayPerSec = tickerAfterTax
              ? liveSnapshot.perSecRate * netFactor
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
                    <button
                      id="btn-ticker-tax-mode"
                      type="button"
                      onClick={() => setTickerAfterTax((v) => !v)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                        tickerAfterTax
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50'
                          : 'bg-slate-800 text-slate-300 ring-1 ring-white/10'
                      }`}
                    >
                      {tickerAfterTax ? '세후 실수령' : '세전'}
                    </button>
                  </div>
                  <span className="tabular-nums font-mono text-base font-bold text-slate-200">
                    {liveSnapshot.timerText}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="tabular-nums text-4xl font-black tracking-tight text-white sm:text-5xl">
                    {formatWon(displayWon)}
                  </div>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 tabular-nums text-xs font-bold text-emerald-300">
                    +{displayPerSec.toFixed(2)}원/초
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-400 tabular-nums">
                  {tickerAfterTax ? (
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
                    정규 {settings.regularHoursPerDay}h{' '}
                    {Math.round(liveSnapshot.progressFraction * 100)}%
                  </span>
                </div>

                {tickerAfterTax ? (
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
                      <div className="mt-1 flex items-center justify-between tabular-nums text-[10px]">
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
            const dailyGross = dailySummary.totalDailyPay;
            const dailyNet = Math.floor(dailyGross * netFactor);
            const dailyTax = Math.max(0, dailyGross - dailyNet);
            return (
              <div className="mt-3.5 rounded-2xl bg-[#0b1120] px-4 py-3.5 ring-1 ring-white/10">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <div className="flex items-center gap-1.5">
                    <span>오늘 급여 추정 (일 기본급 기준)</span>
                    <button
                      id="btn-ticker-tax-mode"
                      type="button"
                      onClick={() => setTickerAfterTax((v) => !v)}
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        tickerAfterTax
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50'
                          : 'bg-slate-800 text-slate-300 ring-1 ring-white/10'
                      }`}
                    >
                      {tickerAfterTax ? '세후' : '세전'}
                    </button>
                  </div>
                  <span className="tabular-nums">
                    실근무 {formatDurationKorean(dailySummary.totalWorkedHours)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="tabular-nums text-3xl font-black text-white">
                    {formatWon(tickerAfterTax ? dailyNet : dailyGross)}
                  </span>
                  <span className="tabular-nums text-xs text-slate-400">
                    {tickerAfterTax ? (
                      <>
                        세전 {formatWon(dailyGross)} · 공제{' '}
                        <strong className="text-rose-400">
                          {dailyTax > 0 ? `-${formatWon(dailyTax)}` : '0원'}
                        </strong>
                      </>
                    ) : (
                      <>
                        기본 {formatWon(dailySummary.dailyBasePay)} + 수당{' '}
                        <strong className="text-emerald-400">
                          {formatWon(dailySummary.extraPay)}
                        </strong>
                      </>
                    )}
                  </span>
                </div>
              </div>
            );
          }

          return null;
        })()}

        {/* 조출 / 정규 + 새벽·야간 직접 지정 5칸 프리셋 */}
        <div className="mt-3.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">
              {activeSession ? '인정 출근 시각 변경' : '출근 시각 빠른 지정'}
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
                    className={`text-[10px] ${isSelected ? 'text-sky-300' : 'text-slate-400'}`}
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
                    className={`text-[10px] ${isCustomActive ? 'text-amber-300' : 'text-slate-400'}`}
                  >
                    새벽·야간
                  </div>
                </button>
              );
            })()}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            이른 출근은 인정 출근 시각을 지정해요. 평일 조출 수당은 실근무가 정규 시간을 넘긴 경우에만 그 초과분에 반영돼요.
          </p>
        </div>

        {/* 원터치 출근하기 / 퇴근하기 버튼 (+ 출근 취소) */}
        <div className="mt-3 flex gap-2">
          <button
            id="btn-clock-toggle"
            type="button"
            onClick={() => {
              if (activeSession) {
                const clockOutAt = Date.now();
                if (settings.promptOnManualClockOut && clockOutAt > activeSession.recognizedStartEpochMillis) {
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

      {/* 정산 기간 (16~15) 누적 합산 & 월급 명세 */}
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
                <div className="text-[11px] font-bold">이번 정산</div>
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
                <div className="text-[11px] font-bold">지난 정산</div>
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

            {/* 정산 기간(16~15) 일 누적 합산 + 누적액 비례 세금/공제 실수령 */}
            <div className="mt-3.5">
              <h2 className="text-sm font-bold text-emerald-300">정산 누적 예상 실수령액</h2>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <div className="tabular-nums text-4xl font-black tracking-tight text-white">
                  {formatWon(periodAccrued.netPay)}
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
              <p className="mt-1 tabular-nums text-xs text-slate-300">
                근무 {periodSummary.workDays}일 · {formatDurationKorean(periodSummary.totalWorkedHours)}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                근무일의 기본급과 수당을 합산한 세후 추정액이에요. 기록 탭의 실근무 환산액과는 계산 기준이 달라요.
                {periodOffset < 0 && ' 지난 정산은 현재 급여 설정으로 다시 계산한 추정치예요.'}
              </p>
            </div>

            {/* 누적 세전 지급 vs 누적 비례 공제 요약 & 비율 바 */}
            <div className="mt-3.5 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/6">
              {periodAccrued.gross > 0 && (
                <div className="mb-2.5">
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
                    <span>비례 공제 {dedRatioPct}%</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-xs text-slate-300">누적 급여 (세전)</div>
                  <div className="mt-0.5 tabular-nums text-sm font-bold text-emerald-400">
                    {formatWon(periodAccrued.gross)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-300">예상 세금 · 공제</div>
                  <div className="mt-0.5 tabular-nums text-sm font-bold text-rose-400">
                    {periodAccrued.totalDeduction > 0
                      ? `-${formatWon(periodAccrued.totalDeduction)}`
                      : '0원'}
                  </div>
                </div>
              </div>
            </div>

            {/* 누적 지급·비례 공제 세부 명세 아코디언 토글 */}
            <button
              id="btn-toggle-payslip-details"
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="mt-3 flex w-full items-center justify-between rounded-xl bg-slate-800/60 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-800"
            >
              <span>누적 지급 · 비례 공제 상세 {showDetails ? '접기' : '펼치기'}</span>
              {showDetails ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {showDetails && (
              <div className="mt-3 border-t border-white/8 pt-3">
                <h3 className="text-xs font-bold text-slate-200">누적 지급 내역 (세전)</h3>
                <div className="mt-2 space-y-1.5 text-xs">
                  <SummaryLine
                    label="누적 기본급 (근무일 기준)"
                    value={formatWon(periodAccrued.baseAccrued)}
                  />
                  <SummaryLine
                    label={`누적 연장·휴일·야간 수당 (환산 ${formatHours(periodSummary.equivalentOvertimeHours)})`}
                    value={formatWon(periodAccrued.extraAccrued)}
                    valueClass="text-emerald-400"
                  />
                  {periodAccrued.bonus > 0 && (
                    <SummaryLine
                      label="기간 상여 · 기타 수당"
                      value={formatWon(periodAccrued.bonus)}
                      valueClass="text-amber-300"
                    />
                  )}
                </div>

                <div className="my-3 border-t border-white/8" />

                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-200">누적 비례 공제 내역</h3>
                  <span className="text-[10px] text-slate-400">
                    {settings.useSimplifiedTaxTable
                      ? `2026 간이세액표 ${settings.taxWithholdingPercent}% 비례`
                      : `고정세율 ${(settings.incomeTaxRate * 100).toFixed(2)}% 비례`}
                  </span>
                </div>
                <div className="mt-2 space-y-1.5 text-xs">
                  <SummaryLine label="근로소득세 (비례)" value={formatWon(periodAccrued.incomeTax)} />
                  <SummaryLine
                    label="지방소득세 (10%)"
                    value={formatWon(periodAccrued.localIncomeTax)}
                  />
                  <SummaryLine
                    label="건강보험료 (비례)"
                    value={formatWon(periodAccrued.healthBase)}
                  />
                  <SummaryLine
                    label="장기요양보험료 (비례)"
                    value={formatWon(periodAccrued.healthLtc)}
                  />
                  <SummaryLine
                    label="국민연금 (비례)"
                    value={formatWon(periodAccrued.nationalPension)}
                  />
                  <SummaryLine
                    label={`고용보험 (${(settings.employmentInsuranceRate * 100).toFixed(2)}%)`}
                    value={formatWon(periodAccrued.employmentInsurance)}
                  />
                  {periodAccrued.unionFee > 0 && (
                    <SummaryLine
                      label="회비 · 고정공제 (비례)"
                      value={formatWon(periodAccrued.unionFee)}
                    />
                  )}
                  {periodAccrued.extraDeduction > 0 && (
                    <SummaryLine
                      label="기간 기타 공제"
                      value={formatWon(periodAccrued.extraDeduction)}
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
  { label: '06:00', sub: '이른 출근', hour: 6, minute: 0 },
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
  const [dayOffset, setDayOffset] = useState(initialDayOffset);
  const [timeStr, setTimeStr] = useState(initialTime);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [h, m] = timeStr.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;
    onApply(h, m, dayOffset);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
      <form
        onSubmit={handleSubmit}
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">새벽 · 야간 출근 시각 직접 지정</h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              새벽 5시 조출(야간 중첩 자동 적용)이나 야간 교대 출근 시각을 자유롭게 지정하세요.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400">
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
                  <div className="text-[10px] text-slate-400">{c.sub}</div>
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
            ? `${dayOffset < 0 ? '어제 ' : ''}${timeStr}로 인정 시각 변경`
            : `${dayOffset < 0 ? '어제 ' : ''}${timeStr}로 출근 시작`}
        </button>
      </form>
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

function ManualClockOutModal({
  referenceMillis,
  nowMillis,
  activeSession,
  settings,
  onClose,
  onConfirm,
}: {
  referenceMillis: number;
  nowMillis: number;
  activeSession: ActiveSession;
  settings: SalarySettings;
  onClose: () => void;
  onConfirm: (endMillis: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [extraCount, setExtraCount] = useState(4);
  const [customTime, setCustomTime] = useState(() => formatTime(referenceMillis));
  const [customTimeError, setCustomTimeError] = useState(false);

  const unit = settings.clockOutUnitMinutes || 15;
  const range = settings.clockOutRangeMinutes || 30;
  const refDateStr = todayLocalDateStr(referenceMillis);

  const { primarySlots, expandedSlots } = useMemo(
    () => computeClockOutOptions(referenceMillis, unit, range, extraCount),
    [referenceMillis, unit, range, extraCount],
  );

  const renderSlotButton = (slotMillis: number, isPrimary: boolean) => {
    const isBeforeStart = slotMillis <= activeSession.recognizedStartEpochMillis;
    const slotDateStr = todayLocalDateStr(slotMillis);
    const dayPrefix = slotDateStr !== refDateStr ? '전날 ' : '';
    const shift = !isBeforeStart
      ? calculateShift(
          activeSession.recognizedStartEpochMillis,
          slotMillis,
          activeSession.isHoliday,
          settings.defaultBreakMinutes,
          settings,
        )
      : null;

    return (
      <button
        key={slotMillis}
        type="button"
        disabled={isBeforeStart}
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
          <span className="text-[10px] font-semibold text-rose-300">퇴근</span>
        </div>
        {shift ? (
          <div className="mt-1 tabular-nums text-[11px] text-slate-300">
            <span>실근무 {formatDurationKorean(shift.totalWorkedHours)}</span>
            {shift.totalExtraPay > 0 && (
              <span className="ml-1.5 font-bold text-emerald-400">
                +{formatWon(shift.totalExtraPay)}
              </span>
            )}
          </div>
        ) : (
          <div className="mt-1 text-[10px] text-slate-500">출근 시각 이전</div>
        )}
      </button>
    );
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [h, m] = customTime.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;

    let candidate = localDateTimeToMillis(refDateStr, h, m);
    // 자정 직후(예: 00:15)에 전날 23:45 입력 시 전날로 보정
    if (candidate > referenceMillis + 12 * 3600_000) {
      candidate -= 24 * 3600_000;
    } else if (candidate <= activeSession.recognizedStartEpochMillis) {
      const nextDay = candidate + 24 * 3600_000;
      if (nextDay <= referenceMillis + 12 * 3600_000) {
        candidate = nextDay;
      }
    }
    if (candidate <= activeSession.recognizedStartEpochMillis || candidate > Date.now()) {
      setCustomTimeError(true);
      return;
    }
    onConfirm(candidate);
  };

  return (
    <div
      id="modal-manual-clockout"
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

            {/* 현재 시각 그대로 퇴근 */}
            <button
              id="btn-clockout-exact-now"
              type="button"
              disabled={nowMillis <= activeSession.recognizedStartEpochMillis}
              onClick={() => onConfirm(Date.now())}
              className="flex w-full items-center justify-between rounded-xl bg-[#0b1120] px-3.5 py-2.5 text-xs font-semibold text-slate-200 ring-1 ring-white/10 hover:bg-slate-800 disabled:opacity-35"
            >
              <span>현재 시각 그대로 저장</span>
              <span className="tabular-nums font-bold text-sky-300">
                {formatTime(nowMillis)}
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
                  퇴근 시각은 인정 출근 이후, 현재 시각 이내로 선택해 주세요.
                </p>
              )}
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

