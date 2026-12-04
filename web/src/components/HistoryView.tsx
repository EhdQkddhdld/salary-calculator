import { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  addDays,
  addMonths,
  calculatePeriodSummary,
  calculateRecordShift,
  calculateShift,
  getBillingPeriod,
  isInPeriod,
  isWeekend,
  localDateFromMillis,
  localDateTimeToMillis,
  parseLocalDate,
  recordDate,
  todayLocalDateStr,
} from '../domain/calculator';
import {
  formatDateKorean,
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
  getRegularHoursPerDay,
  getRecordedBreakSchedule,
} from '../domain/models';
import { generateId } from '../storage/stateStore';
import { ConfirmModal, DecimalInput, ToggleSwitch } from './FormControls';

interface HistoryViewProps {
  settings: SalarySettings;
  records: WorkRecord[];
  adjustments: PeriodAdjustment[];
  activeSession: ActiveSession | null;
  onAddRecord: (record: WorkRecord) => void;
  onUpdateRecord: (record: WorkRecord) => void;
  onDeleteRecord: (id: string) => void;
  onApplyBreakSchedule: (recordIds: ReadonlySet<string>, breakMinutes: number) => void;
}

export function HistoryView({
  settings,
  records,
  adjustments,
  activeSession,
  onAddRecord,
  onUpdateRecord,
  onDeleteRecord,
  onApplyBreakSchedule,
}: HistoryViewProps) {
  const [periodOffset, setPeriodOffset] = useState(0);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => todayLocalDateStr().slice(0, 7) + '-01');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<null | { editing: WorkRecord | null }>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [showApplyBreakSchedule, setShowApplyBreakSchedule] = useState(false);
  const breakSchedule = settings.defaultBreakMinutes;
  const recordsWithDifferentBreaks = useMemo(
    () => records.filter(
      (record) => record.breakMinutes !== breakSchedule || getRecordedBreakSchedule(record) !== breakSchedule,
    ),
    [records, breakSchedule],
  );

  const todayStr = todayLocalDateStr();
  const period = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, periodOffset),
    [todayStr, settings.periodStartDay, periodOffset],
  );
  const currentPeriod = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, 0),
    [todayStr, settings.periodStartDay],
  );
  const prevPeriod = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, -1),
    [todayStr, settings.periodStartDay],
  );

  const changePeriod = (offset: number) => {
    const referenceDate = offset === 0
      ? todayStr
      : getBillingPeriod(todayStr, settings.periodStartDay, offset).endDate;
    setPeriodOffset(offset);
    setCalendarMonth(referenceDate.slice(0, 7) + '-01');
    setSelectedDate(null);
  };

  const selectCalendarDate = (date: string | null) => {
    setSelectedDate(date);
    if (date && (date < period.startDate || date > period.endDate)) {
      const currentStart = parseLocalDate(period.startDate);
      const selectedStart = parseLocalDate(getBillingPeriod(date, settings.periodStartDay).startDate);
      const offset = (selectedStart.getFullYear() - currentStart.getFullYear()) * 12
        + selectedStart.getMonth() - currentStart.getMonth();
      setPeriodOffset(periodOffset + offset);
    }
  };

  // 선택된 정산 기간의 실효 공제율 계산 (홈 화면 세후 실수령 기준과 통일)
  const netFactor = useMemo(() => {
    const summary = calculatePeriodSummary(records, period, settings, {
      activeStartMillis: activeSession?.recognizedStartEpochMillis ?? null,
      activeIsHoliday: activeSession?.isHoliday ?? false,
      nowMillis: Date.now(),
      adjustments,
    });
    const regularDed = Math.max(0, summary.totalDeduction - summary.extraDeduction);
    const rate =
      summary.grossPay > 0 ? Math.min(0.6, Math.max(0, regularDed / summary.grossPay)) : 0;
    return 1 - rate;
  }, [records, period, settings, activeSession, adjustments]);

  // 이번 주(월~일) 연장·휴일 실근무 합계
  const weeklyOvertime = useMemo(() => {
    const refDate = parseLocalDate(todayStr);
    const dow = refDate.getDay();
    const offsetFromMonday = dow === 0 ? 6 : dow - 1;
    const weekStart = addDays(todayStr, -offsetFromMonday);
    const weekEnd = addDays(weekStart, 6);

    let overtimeHours = 0;
    for (const r of records) {
      const d = recordDate(r);
      if (d < weekStart || d > weekEnd) continue;
      const b = calculateRecordShift(r, settings);
      overtimeHours += Math.max(0, b.totalWorkedHours - b.regularHours);
    }

    const nowMillis = Date.now();
    if (activeSession && nowMillis > activeSession.recognizedStartEpochMillis) {
      const activeDate = localDateFromMillis(activeSession.recognizedStartEpochMillis);
      if (activeDate >= weekStart && activeDate <= weekEnd) {
        const b = calculateShift(
          activeSession.recognizedStartEpochMillis,
          nowMillis,
          activeSession.isHoliday,
          settings.defaultBreakMinutes,
          settings,
        );
        overtimeHours += Math.max(0, b.totalWorkedHours - b.regularHours);
      }
    }

    return { weekStart, weekEnd, overtimeHours };
  }, [todayStr, records, activeSession, settings]);

  const weeklyOtHours = weeklyOvertime.overtimeHours;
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

  const periodRecords = useMemo(
    () =>
      records
        .filter((r) => isInPeriod(r, period))
        .sort((a, b) => b.recognizedStartEpochMillis - a.recognizedStartEpochMillis),
    [records, period],
  );
  const visibleRecords = selectedDate
    ? periodRecords.filter((record) => recordDate(record) === selectedDate)
    : periodRecords;

  const totals = useMemo(() => {
    let totalHours = 0;
    let totalOvertimeHours = 0;
    let totalGrossPay = 0;
    let totalNetPay = 0;
    for (const r of periodRecords) {
      const b = calculateRecordShift(r, settings);
      const regPay = b.regularHours > 0 ? Math.round(b.regularHours * settings.hourlyWage) : 0;
      const shiftGross = regPay + b.totalExtraPay;
      const shiftNet = Math.floor(shiftGross * netFactor);
      totalHours += b.totalWorkedHours;
      totalOvertimeHours += Math.max(0, b.totalWorkedHours - b.regularHours);
      totalGrossPay += shiftGross;
      totalNetPay += shiftNet;
    }
    return { totalHours, totalOvertimeHours, totalGrossPay, totalNetPay };
  }, [periodRecords, settings, netFactor]);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8">
        <div className="mb-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => changePeriod(0)}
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
            onClick={() => changePeriod(-1)}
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
            onClick={() => changePeriod(periodOffset - 1)}
            className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => changePeriod(0)}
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
            onClick={() => changePeriod(periodOffset + 1)}
            className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 rounded-xl bg-[#0b1120] p-3">
          <h2 className="text-sm font-bold text-emerald-300">실근무 환산액 합계 (세후)</h2>
          <div className="mt-0.5 text-2xl font-black tabular-nums text-white">
            {formatWon(totals.totalNetPay)}
          </div>
          <div className="app-help mt-1.5 space-y-1">
            <p>실근무 기본급에 수당을 더하고 예상 공제액을 뺀 금액이에요.</p>
            <p>홈의 정산 누적 예상액과는 계산 기준이 달라요.</p>
            {periodOffset < 0 && (
              <p>지난 정산은 현재 급여 설정으로 다시 계산한 추정치예요.</p>
            )}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-xl bg-[#0b1120] p-2">
            <div className="text-xs text-slate-300">기록 수</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-white">
              {periodRecords.length}건
            </div>
          </div>
          <div className="rounded-xl bg-[#0b1120] p-2">
            <div className="text-xs text-slate-300">실근무</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-sky-300">
              {formatDurationKorean(totals.totalHours)}
            </div>
          </div>
          <div className="rounded-xl bg-[#0b1120] p-2">
            <div className="text-xs text-slate-300">OT</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-amber-300">
              {formatDurationKorean(totals.totalOvertimeHours)}
            </div>
          </div>
        </div>

        <div
          id="weekly-overtime-card"
          className="mt-2.5 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/6"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-300">
              이번 주 OT ({weeklyOvertime.weekStart.slice(5)}~{weeklyOvertime.weekEnd.slice(5)})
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
          <div className="mt-1.5 flex items-center justify-between tabular-nums text-[10px] text-slate-400">
            <span>주 52h 기준 · 기본 {+weeklyBaseHours.toFixed(2)}h</span>
            <span className={weeklyOtOver > 0 ? 'font-bold text-rose-400' : 'text-slate-300'}>
              {weeklyOtOver > 0
                ? `OT 기준 ${formatHours(weeklyOtOver)} 초과`
                : `남은 OT ${formatHours(weeklyOtRemaining)}`}
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <button
            id="btn-add-manual-record"
            type="button"
            onClick={() => setModalMode({ editing: null })}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-2 py-2.5 text-xs font-bold text-slate-100 transition hover:bg-slate-700"
          >
            <Plus className="h-4 w-4" />
            <span>근무 기록 수동 추가</span>
          </button>
          <button
            type="button"
            aria-expanded={calendarOpen}
            aria-controls="history-calendar"
            onClick={() => {
              setCalendarOpen(!calendarOpen);
              setSelectedDate(null);
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-sky-500/15 px-3 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
          >
            <Calendar className="h-4 w-4" />
            {calendarOpen ? '달력 접기' : '달력 보기'}
          </button>
        </div>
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

      {calendarOpen && (
        <HistoryCalendar
          monthStart={calendarMonth}
          today={todayStr}
          records={records}
          settings={settings}
          selectedDate={selectedDate}
          onSelectDate={selectCalendarDate}
          onChangeMonth={(offset) => {
            setCalendarMonth((month) => addMonths(month, offset));
            setSelectedDate(null);
          }}
        />
      )}

      {visibleRecords.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] px-4 py-10 text-center text-xs text-slate-400 ring-1 ring-white/6">
          {selectedDate ? '선택한 날짜에 근무 기록이 없습니다.' : (
            <>
              이 정산 기간에 저장된 근무 기록이 없습니다.
              <br />
              홈에서 출퇴근을 기록하거나 위 버튼으로 수동 추가해 주세요.
            </>
          )}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {visibleRecords.map((rec) => {
            const b = calculateRecordShift(rec, settings);
            const dateStr = recordDate(rec);
            const endDateStr = localDateFromMillis(rec.endEpochMillis);
            const regPay = b.regularHours > 0 ? Math.round(b.regularHours * settings.hourlyWage) : 0;
            const shiftGross = regPay + b.totalExtraPay;
            const shiftNet = Math.floor(shiftGross * netFactor);
            return (
              <li
                key={rec.id}
                className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-bold text-white">{formatDateKorean(dateStr)}</span>
                      <span className="text-xs font-semibold text-sky-300">
                        {formatDurationKorean(b.totalWorkedHours)}
                      </span>
                      {rec.isHoliday && (
                        <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          휴일
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 tabular-nums text-xs text-slate-300">
                      인정 {formatTime(rec.recognizedStartEpochMillis)} →{' '}
                      {endDateStr !== dateStr && `${formatDateKorean(endDateStr)} `}
                      {formatTime(rec.endEpochMillis)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <div className="mr-1 whitespace-nowrap text-right tabular-nums">
                      <div className="text-[11px] text-slate-300">세후 환산액</div>
                      <div className="text-sm font-bold text-emerald-400">
                        {formatWon(shiftNet)}
                      </div>
                      <div className="text-[11px] text-slate-300">
                        세전 {formatWon(shiftGross)}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="기록 수정"
                      onClick={() => setModalMode({ editing: rec })}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="기록 삭제"
                      onClick={() => setDeleteTargetId(rec.id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                  {b.regularHours > 0 && (
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                      정규 {formatHours(b.regularHours)}
                    </span>
                  )}
                  {b.earlyOvertimeHours > 0 && (
                    <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-sky-300">
                      조출 {formatHours(b.earlyOvertimeHours)}
                    </span>
                  )}
                  {b.weekdayOvertimeHours > 0 && (
                    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                      연장 {formatHours(b.weekdayOvertimeHours)}
                    </span>
                  )}
                  {b.holidayHours > 0 && (
                    <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-amber-300">
                      휴일 {formatHours(b.holidayHours)}
                    </span>
                  )}
                  {b.holidayOvertimeHours > 0 && (
                    <span className="rounded-md bg-orange-500/15 px-2 py-0.5 text-orange-300">
                      휴일연장 {formatHours(b.holidayOvertimeHours)}
                    </span>
                  )}
                  {b.nightHolidayHours > 0 && (
                    <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-indigo-300">
                      야간 +{formatHours(b.nightHolidayHours)}
                    </span>
                  )}
                </div>

                {rec.memo && <p className="mt-2 text-xs text-slate-400">{rec.memo}</p>}
              </li>
            );
          })}
        </ul>
      )}

      {modalMode && (
        <RecordFormModal
          initial={modalMode.editing}
          initialDate={selectedDate ?? todayStr}
          settings={settings}
          netFactor={netFactor}
          onClose={() => setModalMode(null)}
          onSave={(rec) => {
            if (modalMode.editing) {
              onUpdateRecord(rec);
            } else {
              onAddRecord(rec);
            }
            setModalMode(null);
          }}
        />
      )}

      {showApplyBreakSchedule && recordsWithDifferentBreaks.length > 0 && (
        <ConfirmModal
          title="기존 기록에 휴게 기준을 일괄 적용할까요?"
          message={`전체 기간에서 ${recordsWithDifferentBreaks.length}건의 휴게를 ${breakSchedule}분, 하루 정규 기준을 ${formatDurationKorean(getRegularHoursPerDay(settings))}으로 적용해요. 직접 입력한 휴게도 바뀌고 실근무·OT·급여가 다시 계산돼요.`}
          confirmLabel="일괄 적용"
          onCancel={() => setShowApplyBreakSchedule(false)}
          onConfirm={() => {
            onApplyBreakSchedule(new Set(recordsWithDifferentBreaks.map((record) => record.id)), breakSchedule);
            setShowApplyBreakSchedule(false);
          }}
        />
      )}

      {deleteTargetId && (
        <ConfirmModal
          title="근무 기록을 삭제할까요?"
          message="삭제한 기록은 복구할 수 없습니다."
          confirmLabel="삭제"
          danger
          onCancel={() => setDeleteTargetId(null)}
          onConfirm={() => {
            onDeleteRecord(deleteTargetId);
            setDeleteTargetId(null);
          }}
        />
      )}
    </div>
  );
}

function HistoryCalendar({
  monthStart,
  today,
  records,
  settings,
  selectedDate,
  onSelectDate,
  onChangeMonth,
}: {
  monthStart: string;
  today: string;
  records: WorkRecord[];
  settings: SalarySettings;
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
  onChangeMonth: (offset: number) => void;
}) {
  const nextMonthStart = addMonths(monthStart, 1);
  const monthDate = parseLocalDate(monthStart);
  const recordsByDate = new Map<string, { count: number; workedHours: number; overtimeHours: number }>();
  for (const record of records) {
    const date = recordDate(record);
    if (date < monthStart || date >= nextMonthStart) continue;
    const shift = calculateRecordShift(record, settings);
    const day = recordsByDate.get(date) ?? { count: 0, workedHours: 0, overtimeHours: 0 };
    day.count++;
    day.workedHours += shift.totalWorkedHours;
    day.overtimeHours += Math.max(0, shift.totalWorkedHours - shift.regularHours);
    recordsByDate.set(date, day);
  }

  const dates: string[] = [];
  for (let date = monthStart; date < nextMonthStart; date = addDays(date, 1)) {
    dates.push(date);
  }

  return (
    <section
      id="history-calendar"
      aria-label="근무 기록 달력"
      className="space-y-3 rounded-2xl bg-[#111827] p-3 ring-1 ring-white/8"
    >
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="달력 이전 달"
          className="rounded-lg bg-slate-800 p-2 text-slate-300 hover:bg-slate-700"
          onClick={() => onChangeMonth(-1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <h2 className="text-sm font-bold tabular-nums text-slate-100">
          {monthDate.getFullYear()}년 {monthDate.getMonth() + 1}월
        </h2>
        <button
          type="button"
          aria-label="달력 다음 달"
          className="rounded-lg bg-slate-800 p-2 text-slate-300 hover:bg-slate-700"
          onClick={() => onChangeMonth(1)}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="flex min-h-6 items-center justify-between gap-2 px-1 text-xs">
        {selectedDate ? (
          <>
            <span className="font-semibold text-slate-100">{formatDateKorean(selectedDate)} 기록</span>
            <button
              type="button"
              className="rounded-md px-2 py-1 font-semibold text-sky-300 hover:bg-slate-800"
              onClick={() => onSelectDate(null)}
            >
              전체 기록 보기
            </button>
          </>
        ) : (
          <span className="flex flex-wrap gap-x-2 text-slate-300">
            <span className="text-emerald-300">실근무</span>
            <span className="text-amber-300">+ OT</span>
          </span>
        )}
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {['일', '월', '화', '수', '목', '금', '토'].map((day) => (
          <span key={day} className="text-[10px] font-semibold text-slate-400">{day}</span>
        ))}
        {Array.from({ length: monthDate.getDay() }, (_, index) => (
          <span key={index} aria-hidden="true" />
        ))}
        {dates.map((date) => {
          const work = recordsByDate.get(date);
          const workedLabel = work ? `${Number(work.workedHours.toFixed(2))}h` : '';
          const overtimeLabel = work && work.overtimeHours > 0
            ? `+${Number(work.overtimeHours.toFixed(2))}h`
            : '';
          const selected = date === selectedDate;
          let color = 'bg-[#0b1120] text-slate-300';
          if (selected) color = 'bg-sky-400/20 text-sky-100 ring-1 ring-inset ring-sky-400';
          else if (date === today) color = 'bg-[#0b1120] text-sky-200 ring-1 ring-inset ring-sky-400/40';
          else if (work) color = 'bg-emerald-500/10 text-emerald-200';
          return (
            <button
              key={date}
              type="button"
              aria-label={`${formatDateKorean(date)} 근무 기록 ${work?.count ?? 0}건${work ? ` · 실근무 ${workedLabel}` : ''}${overtimeLabel ? ` · OT ${overtimeLabel}` : ''}`}
              aria-pressed={selected}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => onSelectDate(selected ? null : date)}
              className={`flex min-h-14 flex-col items-center rounded-lg px-0.5 py-1 text-[11px] font-semibold tabular-nums ${color}`}
            >
              <span>{Number(date.slice(8))}</span>
              <span className="whitespace-nowrap text-[9px] leading-tight text-emerald-300">{workedLabel}</span>
              <span className="whitespace-nowrap text-[9px] leading-tight text-amber-300">{overtimeLabel}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function RecordFormModal({
  initial,
  initialDate,
  settings,
  netFactor,
  onClose,
  onSave,
}: {
  initial: WorkRecord | null;
  initialDate: string;
  settings: SalarySettings;
  netFactor: number;
  onClose: () => void;
  onSave: (record: WorkRecord) => void;
}) {
  const [dateStr, setDateStr] = useState(() =>
    initial ? recordDate(initial) : initialDate,
  );
  const [startTime, setStartTime] = useState(() =>
    initial ? formatTime(initial.recognizedStartEpochMillis) : '08:30',
  );
  const [endTime, setEndTime] = useState(() =>
    initial ? formatTime(initial.endEpochMillis) : '17:30',
  );
  const [isHoliday, setIsHoliday] = useState(() =>
    initial ? initial.isHoliday : isWeekend(todayLocalDateStr()),
  );
  const [breakMinutes, setBreakMinutes] = useState(() =>
    initial ? initial.breakMinutes : settings.defaultBreakMinutes,
  );
  const [scheduledBreakMinutes, setScheduledBreakMinutes] = useState(() =>
    initial ? getRecordedBreakSchedule(initial) : settings.defaultBreakMinutes,
  );
  const [memo, setMemo] = useState(() => initial?.memo ?? '');
  const currentBreakMinutes = settings.defaultBreakMinutes;
  const draftBreakMinutes = Math.max(0, Math.trunc(breakMinutes));
  const canApplyCurrentBreak =
    draftBreakMinutes !== currentBreakMinutes || scheduledBreakMinutes !== currentBreakMinutes;

  const { startMs, endMs } = useMemo(() => {
    if (
      initial && dateStr === recordDate(initial)
      && startTime === formatTime(initial.recognizedStartEpochMillis)
      && endTime === formatTime(initial.endEpochMillis)
    ) {
      return { startMs: initial.recognizedStartEpochMillis, endMs: initial.endEpochMillis };
    }
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const startMs = localDateTimeToMillis(dateStr, sh || 0, sm || 0);
    let endMs = localDateTimeToMillis(dateStr, eh || 0, em || 0);
    if (endMs <= startMs) endMs += 24 * 60 * 60 * 1000;
    return { startMs, endMs };
  }, [initial, dateStr, startTime, endTime]);

  const previewShift = useMemo(() => {
    const b = calculateShift(
      startMs,
      endMs,
      isHoliday,
      draftBreakMinutes,
      settings,
      scheduledBreakMinutes,
    );
    const regPay = b.regularHours > 0 ? Math.round(b.regularHours * settings.hourlyWage) : 0;
    const gross = regPay + b.totalExtraPay;
    const net = Math.floor(gross * netFactor);
    return { b, gross, net };
  }, [startMs, endMs, isHoliday, draftBreakMinutes, settings, scheduledBreakMinutes, netFactor]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      id: initial?.id ?? generateId(),
      rawStartEpochMillis: initial ? initial.rawStartEpochMillis : startMs,
      recognizedStartEpochMillis: startMs,
      endEpochMillis: endMs,
      isHoliday,
      breakMinutes: draftBreakMinutes,
      scheduledBreakMinutes,
      memo: memo.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-form-title"
        onSubmit={handleSubmit}
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <h3 id="record-form-title" className="text-base font-bold text-white">
            {initial ? '근무 기록 수정' : '근무 기록 수동 추가'}
          </h3>
          <button type="button" aria-label="닫기" onClick={onClose} className="rounded-lg p-1 text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-400">근무 날짜</label>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => {
                setDateStr(e.target.value);
                if (!initial) setIsHoliday(isWeekend(e.target.value));
              }}
              className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-400">인정 출근 시각</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                퇴근 시각 (익일 자동)
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
            </div>
          </div>

          <DecimalInput
            label="휴게 시간 (분)"
            value={breakMinutes}
            onChange={setBreakMinutes}
            integerOnly
            suffix="분"
          />

          {initial && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0b1120] px-3 py-2 ring-1 ring-white/8">
              <span className="text-[11px] text-slate-300">
                설정 휴게 {currentBreakMinutes}분 · 정규 기준 {formatDurationKorean(getRegularHoursPerDay(settings))}
              </span>
              <button
                type="button"
                disabled={!canApplyCurrentBreak}
                onClick={() => {
                  setBreakMinutes(currentBreakMinutes);
                  setScheduledBreakMinutes(currentBreakMinutes);
                }}
                className="rounded-lg bg-sky-500/15 px-2.5 py-2 text-xs font-semibold text-sky-300 disabled:bg-slate-800 disabled:text-slate-400"
              >
                {canApplyCurrentBreak ? '현재 휴게 기준 적용' : '현재 휴게 기준 적용됨'}
              </button>
            </div>
          )}

          <ToggleSwitch
            label="휴일 근무 적용"
            description={`휴일 ${settings.holidayMultiplier}배 / ${formatHours(getRegularHoursPerDay(settings, scheduledBreakMinutes))} 초과 ${settings.holidayOvertimeMultiplier}배`}
            checked={isHoliday}
            onChange={setIsHoliday}
          />

          <div>
            <label className="block text-[11px] font-medium text-slate-400">메모 (선택)</label>
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 특근, 야간 작업"
              className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
            />
          </div>
          <p aria-live="polite" className="text-xs tabular-nums text-slate-300">
            {isHoliday
              ? `휴일 ${formatHours(previewShift.b.holidayHours)} · 휴일 연장 ${formatHours(previewShift.b.holidayOvertimeHours)}`
              : `정규 ${formatHours(previewShift.b.regularHours)} · OT ${formatHours(previewShift.b.earlyOvertimeHours + previewShift.b.weekdayOvertimeHours)}`}
          </p>

          {/* 실시간 계산 미리보기 (세후 총급여) */}
          <div className="flex items-center justify-between rounded-xl bg-[#0b1120] px-3.5 py-2.5 text-xs ring-1 ring-white/8 tabular-nums">
            <span className="text-slate-400">
              실근무{' '}
              <strong className="text-slate-100">
                {formatHours(previewShift.b.totalWorkedHours)}
              </strong>
              {previewShift.b.nightHolidayHours > 0
                ? ` · 야간 ${formatHours(previewShift.b.nightHolidayHours)}`
                : ''}
            </span>
            <span className="text-right">
              <strong className="font-bold text-emerald-400">
                세후 {formatWon(previewShift.net)}
              </strong>
              <span className="ml-1.5 text-[10px] text-slate-500">
                (세전 {formatWon(previewShift.gross)})
              </span>
            </span>
          </div>
        </div>

        <button
          type="submit"
          className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400"
        >
          {initial ? '수정 내용 저장' : '기록 저장'}
        </button>
      </form>
    </div>
  );
}
