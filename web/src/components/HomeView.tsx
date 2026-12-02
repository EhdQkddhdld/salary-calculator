import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  calculateDailySummary,
  calculateLiveEarnings,
  calculatePeriodSummary,
  calculateWeeklySummary,
  getBillingPeriod,
  isWeekend,
  localDateFromMillis,
  localDateTimeToMillis,
  todayLocalDateStr,
} from '../domain/calculator';
import {
  formatHours,
  formatPeriodLabel,
  formatTime,
  formatWon,
  parseNumericInput,
} from '../domain/formatters';
import {
  type ActiveSession,
  type PeriodAdjustment,
  type SalarySettings,
  type WorkRecord,
  getFixedBaseTotal,
} from '../domain/models';
import { generateId } from '../storage/stateStore';

type PayTab = 'daily' | 'weekly' | 'monthly';

interface HomeViewProps {
  settings: SalarySettings;
  records: WorkRecord[];
  adjustments: PeriodAdjustment[];
  activeSession: ActiveSession | null;
  onClockIn: (isHoliday: boolean) => void;
  onClockOut: () => void;
  onUpdateActiveRecognizedStart: (recognizedMillis: number) => void;
  onToggleActiveHoliday: (isHoliday: boolean) => void;
  onAddAdjustment: (adj: PeriodAdjustment) => void;
  onDeleteAdjustment: (id: string) => void;
  onOpenWizard: () => void;
}

export function HomeView({
  settings,
  records,
  adjustments,
  activeSession,
  onClockIn,
  onClockOut,
  onUpdateActiveRecognizedStart,
  onToggleActiveHoliday,
  onAddAdjustment,
  onDeleteAdjustment,
  onOpenWizard,
}: HomeViewProps) {
  const [payTab, setPayTab] = useState<PayTab>('monthly');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [nowMillis, setNowMillis] = useState(() => Date.now());
  const [idleHoliday, setIdleHoliday] = useState(() => isWeekend(todayLocalDateStr()));
  const [showAdjModal, setShowAdjModal] = useState(false);

  // 1초 실시간 급여 티커 타이머
  useEffect(() => {
    if (!activeSession) return;
    setNowMillis(Date.now());
    const id = window.setInterval(() => {
      setNowMillis(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const todayStr = todayLocalDateStr(nowMillis);
  const period = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, periodOffset),
    [todayStr, settings.periodStartDay, periodOffset],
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

  const weeklySummary = useMemo(
    () => calculateWeeklySummary(todayStr, records, settings, summaryOpts),
    [todayStr, records, settings, summaryOpts],
  );

  const periodSummary = useMemo(
    () => calculatePeriodSummary(records, period, settings, summaryOpts),
    [records, period, settings, summaryOpts],
  );

  const periodAdjustments = useMemo(
    () => adjustments.filter((a) => a.periodKey === period.key),
    [adjustments, period.key],
  );

  const fixedBaseTotal = getFixedBaseTotal(settings);

  const handleQuickPresetStart = (hour: number, minute: number) => {
    if (!activeSession) return;
    const baseDate = localDateFromMillis(activeSession.rawStartEpochMillis);
    const nextMillis = localDateTimeToMillis(baseDate, hour, minute);
    onUpdateActiveRecognizedStart(nextMillis);
  };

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
    <div className="space-y-4">
      {/* 최초 실행 (0원 상태) 안내 배너 */}
      {!settings.isConfigured && (
        <section className="rounded-2xl bg-slate-900/90 p-4 ring-1 ring-emerald-500/30">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-bold text-emerald-400">
                <Sparkles className="h-4 w-4" />
                <span>초기 설정이 필요합니다 (현재 0원 시작)</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                근로계약서 연봉과 직전 월급명세서를 입력하면 통상시급(1.0배)과 2026 국세청
                간이세액표 보정 공식을 자동으로 맞춰 드립니다. 모든 데이터는 기기 로컬에만
                저장됩니다.
              </p>
            </div>
          </div>
          <button
            id="btn-open-wizard-banner"
            type="button"
            onClick={onOpenWizard}
            className="mt-3 w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.99]"
          >
            계약서 · 명세서 자동 산출 마법사 시작
          </button>
        </section>
      )}

      {/* 원터치 출근/퇴근 + 실시간 초당 티커 카드 */}
      <section className="rounded-2xl bg-[#111827] p-4 shadow-lg ring-1 ring-white/8">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                activeSession
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  activeSession ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              {activeSession
                ? `근무중 ${formatTime(activeSession.recognizedStartEpochMillis)}~${
                    activeSession.isHoliday ? ' · 휴일' : ''
                  }`
                : '퇴근 상태'}
            </span>
          </div>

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
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              (activeSession ? activeSession.isHoliday : idleHoliday)
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                : 'bg-slate-800/90 text-slate-400 hover:text-slate-200'
            }`}
          >
            {(activeSession ? activeSession.isHoliday : idleHoliday) ? '휴일 근무' : '평일 근무'}
          </button>
        </div>

        {/* 실시간 초당 급여 티커 */}
        {activeSession && liveSnapshot ? (
          <div className="mt-4 rounded-xl bg-[#0b1120] p-4 ring-1 ring-white/6">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-emerald-400">{liveSnapshot.modeLabel}</span>
              <span className="tabular-nums font-mono text-slate-300">
                {liveSnapshot.timerText}
              </span>
            </div>

            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div className="tabular-nums text-3xl font-extrabold tracking-tight text-white">
                {formatWon(liveSnapshot.totalLiveWon)}
              </div>
              <div className="tabular-nums text-xs font-semibold text-emerald-400">
                +{liveSnapshot.perSecRate.toFixed(2)}원/초
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
              <span className="tabular-nums">
                정규 {formatWon(liveSnapshot.baseAccrued)} + 수당{' '}
                {formatWon(liveSnapshot.extraAccrued)}
              </span>
              <span className="tabular-nums">
                정규 8h 진행 {Math.round(liveSnapshot.progressFraction * 100)}%
              </span>
            </div>

            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${Math.round(liveSnapshot.progressFraction * 100)}%` }}
              />
            </div>

            {/* 인정 출근 시각 빠른 프리셋 */}
            <div className="mt-3 flex items-center justify-between gap-1.5">
              <span className="text-[11px] text-slate-400">인정 출근:</span>
              <div className="flex gap-1.5">
                {[
                  [6, 30],
                  [7, 0],
                  [7, 30],
                  [8, 30],
                ].map(([h, m]) => {
                  const label = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                  const activeLabel = formatTime(activeSession.recognizedStartEpochMillis);
                  const isSelected = activeLabel === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => handleQuickPresetStart(h, m)}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums transition ${
                        isSelected
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50'
                          : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex items-center justify-between rounded-xl bg-[#0b1120] px-3.5 py-3 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-500" />
              <span>
                {settings.enableClockInSnap
                  ? `조출 자동 스냅 ON (${String(settings.earlyDeadlineHour).padStart(2, '0')}:${String(settings.earlyDeadlineMinute).padStart(2, '0')} 이후 → ${String(settings.regularStartHour).padStart(2, '0')}:${String(settings.regularStartMinute).padStart(2, '0')})`
                  : '조출 자동 스냅 OFF (실제 출근 시각 적용)'}
              </span>
            </div>
          </div>
        )}

        {/* 원터치 출근하기 / 퇴근하기 버튼 */}
        <button
          id="btn-clock-toggle"
          type="button"
          onClick={() => (activeSession ? onClockOut() : onClockIn(idleHoliday))}
          className={`mt-3.5 flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-base font-bold transition active:scale-[0.99] ${
            activeSession
              ? 'bg-rose-500 text-white hover:bg-rose-400'
              : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
          }`}
        >
          {activeSession ? (
            <>
              <Square className="h-4 w-4 fill-current" />
              <span>퇴근하기 (근무 기록 저장)</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" />
              <span>출근하기</span>
            </>
          )}
        </button>
      </section>

      {/* 3단 급여 전환 탭: [일 급여] [주 급여] [월 급여] */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#111827] p-1 ring-1 ring-white/6">
        {(
          [
            ['daily', '일 급여'],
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

      {/* 일 급여 뷰 */}
      {payTab === 'daily' && (
        <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>오늘 일 급여 ({dailySummary.date})</span>
            <span>A안 · 통상시급 × {settings.regularHoursPerDay}h 기준</span>
          </div>
          <div className="mt-2 tabular-nums text-3xl font-extrabold text-white">
            {formatWon(dailySummary.totalDailyPay)}
          </div>

          <div className="mt-4 space-y-2 border-t border-white/8 pt-3 text-sm">
            <SummaryLine label="일 기본급 (정규)" value={formatWon(dailySummary.dailyBasePay)} />
            <SummaryLine
              label="연장 · 휴일 · 야간 수당"
              value={formatWon(dailySummary.extraPay)}
              valueClass="text-emerald-400"
            />
            <SummaryLine
              label="총 실근무 시간"
              value={formatHours(dailySummary.totalWorkedHours)}
            />
            <SummaryLine
              label="조출 / 평일연장 / 휴일·야간"
              value={`${formatHours(dailySummary.earlyOvertimeHours)} / ${formatHours(dailySummary.weekdayOvertimeHours)} / ${formatHours(dailySummary.holidayAndNightHours)}`}
              muted
            />
          </div>
        </section>
      )}

      {/* 주 급여 뷰 */}
      {payTab === 'weekly' && (
        <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              이번 주 ({weeklySummary.weekStart.slice(5)} ~ {weeklySummary.weekEnd.slice(5)})
            </span>
            <span>근무 {weeklySummary.workDays}일</span>
          </div>
          <div className="mt-2 tabular-nums text-3xl font-extrabold text-white">
            {formatWon(weeklySummary.totalWeeklyPay)}
          </div>

          <div className="mt-4 space-y-2 border-t border-white/8 pt-3 text-sm">
            <SummaryLine label="주 기본급 (A안 합산)" value={formatWon(weeklySummary.weeklyBasePay)} />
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
        <div className="space-y-4">
          {/* 정산 기간 네비게이터 + 실수령 히어로 */}
          <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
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

            <div className="mt-4">
              <div className="text-xs font-medium text-slate-400">예상 실수령액</div>
              <div className="mt-1 tabular-nums text-3xl font-extrabold tracking-tight text-white">
                {formatWon(periodSummary.netPay)}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#0b1120] p-3">
                <div className="text-[11px] text-slate-400">지급 총액</div>
                <div className="mt-0.5 tabular-nums text-base font-bold text-emerald-400">
                  {formatWon(periodSummary.grossPay)}
                </div>
              </div>
              <div className="rounded-xl bg-[#0b1120] p-3">
                <div className="text-[11px] text-slate-400">공제 총액</div>
                <div className="mt-0.5 tabular-nums text-base font-bold text-rose-400">
                  -{formatWon(periodSummary.totalDeduction)}
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                근무 {periodSummary.workDays}일 · 총 {formatHours(periodSummary.totalWorkedHours)}
              </span>
              <span>환산 연장 {formatHours(periodSummary.equivalentOvertimeHours)}</span>
            </div>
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
                        {adj.amount >= 0 ? (adj.isTaxable ? '과세 수당' : '비과세 수당') : '기타 공제'}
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

          {/* 상세 지급 / 공제 명세 */}
          <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
            <h2 className="text-sm font-bold text-slate-100">지급 내역</h2>
            <div className="mt-2.5 space-y-1.5 text-xs">
              <SummaryLine label="기준급" value={formatWon(periodSummary.baseSalary)} />
              {periodSummary.preservationAllowance > 0 && (
                <SummaryLine label="보전수당" value={formatWon(periodSummary.preservationAllowance)} />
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

            <div className="my-3.5 border-t border-white/8" />

            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-100">공제 내역</h2>
              <span className="text-[11px] text-slate-400">
                {settings.useSimplifiedTaxTable
                  ? `2026 간이세액표 ${settings.taxWithholdingPercent}%`
                  : `고정세율 ${(settings.incomeTaxRate * 100).toFixed(2)}%`}
              </span>
            </div>
            <div className="mt-2.5 space-y-1.5 text-xs">
              <SummaryLine label="근로소득세" value={formatWon(periodSummary.incomeTax)} />
              <SummaryLine label="지방소득세 (10%)" value={formatWon(periodSummary.localIncomeTax)} />
              <SummaryLine label="건강보험료" value={formatWon(periodSummary.healthInsuranceBase)} />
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
          </section>
        </div>
      )}

      {/* 기간 상여/기타 항목 추가 모달 */}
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
  const [amountStr, setAmountStr] = useState('');
  const [kind, setKind] = useState<'allowance' | 'deduction'>('allowance');
  const [isTaxable, setIsTaxable] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rawAmt = Math.round(parseNumericInput(amountStr));
    if (rawAmt <= 0) return;
    onSave({
      id: generateId(),
      periodKey,
      label: label.trim() || (kind === 'allowance' ? '기타 수당' : '기타 공제'),
      amount: kind === 'allowance' ? rawAmt : -rawAmt,
      isTaxable: kind === 'allowance' ? isTaxable : false,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10"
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
            className={`rounded-xl py-2 text-xs font-bold ${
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
            className={`rounded-xl py-2 text-xs font-bold ${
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
            <label className="block text-xs text-slate-400">항목명</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={kind === 'allowance' ? '예: 성과급, 식대 보조' : '예: 경조사비, 사우회비'}
              className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400">금액 (원)</label>
            <input
              type="number"
              inputMode="numeric"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0"
              required
              className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm tabular-nums text-white ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500"
            />
          </div>
          {kind === 'allowance' && (
            <label className="flex items-center justify-between rounded-xl bg-[#0b1120] px-3 py-2.5 text-xs text-slate-300">
              <span>과세 소득 포함 (소득세 · 고용보험 반영)</span>
              <input
                type="checkbox"
                checked={isTaxable}
                onChange={(e) => setIsTaxable(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
          )}
        </div>

        <button
          type="submit"
          className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400"
        >
          항목 저장
        </button>
      </form>
    </div>
  );
}
