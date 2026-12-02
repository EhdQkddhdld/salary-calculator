import { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import {
  calculateShift,
  getBillingPeriod,
  isInPeriod,
  isWeekend,
  localDateTimeToMillis,
  recordDate,
  todayLocalDateStr,
} from '../domain/calculator';
import {
  formatDateKorean,
  formatHours,
  formatPeriodLabel,
  formatTime,
  formatWon,
} from '../domain/formatters';
import { type SalarySettings, type WorkRecord } from '../domain/models';
import { generateId } from '../storage/stateStore';

interface HistoryViewProps {
  settings: SalarySettings;
  records: WorkRecord[];
  onAddRecord: (record: WorkRecord) => void;
  onDeleteRecord: (id: string) => void;
}

export function HistoryView({
  settings,
  records,
  onAddRecord,
  onDeleteRecord,
}: HistoryViewProps) {
  const [periodOffset, setPeriodOffset] = useState(0);
  const [showAddModal, setShowAddModal] = useState(false);

  const period = useMemo(
    () => getBillingPeriod(todayLocalDateStr(), settings.periodStartDay, periodOffset),
    [settings.periodStartDay, periodOffset],
  );

  const periodRecords = useMemo(
    () =>
      records
        .filter((r) => isInPeriod(r, period))
        .sort((a, b) => b.recognizedStartEpochMillis - a.recognizedStartEpochMillis),
    [records, period],
  );

  const totals = useMemo(() => {
    let totalHours = 0;
    let totalExtraPay = 0;
    for (const r of periodRecords) {
      const b = calculateShift(
        r.recognizedStartEpochMillis,
        r.endEpochMillis,
        r.isHoliday,
        r.breakMinutes,
        settings,
      );
      totalHours += b.totalWorkedHours;
      totalExtraPay += b.totalExtraPay;
    }
    return { totalHours, totalExtraPay };
  }, [periodRecords, settings]);

  return (
    <div className="space-y-4">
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

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#0b1120] p-2.5">
            <div className="text-[10px] text-slate-400">기록 수</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-white">
              {periodRecords.length}건
            </div>
          </div>
          <div className="rounded-xl bg-[#0b1120] p-2.5">
            <div className="text-[10px] text-slate-400">총 실근무</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-sky-300">
              {formatHours(totals.totalHours)}
            </div>
          </div>
          <div className="rounded-xl bg-[#0b1120] p-2.5">
            <div className="text-[10px] text-slate-400">총 수당</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-emerald-400">
              {formatWon(totals.totalExtraPay)}
            </div>
          </div>
        </div>

        <button
          id="btn-add-manual-record"
          type="button"
          onClick={() => setShowAddModal(true)}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-100 transition hover:bg-slate-700"
        >
          <Plus className="h-4 w-4" />
          <span>근무 기록 수동 추가</span>
        </button>
      </section>

      {periodRecords.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] px-4 py-10 text-center text-xs text-slate-400 ring-1 ring-white/6">
          이 정산 기간에 저장된 근무 기록이 없습니다.
          <br />
          홈에서 출퇴근을 기록하거나 위 버튼으로 수동 추가해 주세요.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {periodRecords.map((rec) => {
            const b = calculateShift(
              rec.recognizedStartEpochMillis,
              rec.endEpochMillis,
              rec.isHoliday,
              rec.breakMinutes,
              settings,
            );
            const dateStr = recordDate(rec);
            return (
              <li
                key={rec.id}
                className="rounded-2xl bg-[#111827] p-4 ring-1 ring-white/8"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">
                        {formatDateKorean(dateStr)}
                      </span>
                      {rec.isHoliday && (
                        <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          휴일
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 tabular-nums text-xs text-slate-400">
                      인정 {formatTime(rec.recognizedStartEpochMillis)} ~{' '}
                      {formatTime(rec.endEpochMillis)} (실근무 {formatHours(b.totalWorkedHours)})
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-sm font-bold text-emerald-400">
                      +{formatWon(b.totalExtraPay)}
                    </span>
                    <button
                      type="button"
                      aria-label="기록 삭제"
                      onClick={() => onDeleteRecord(rec.id)}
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

                {rec.memo && (
                  <p className="mt-2 text-xs text-slate-400">{rec.memo}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {showAddModal && (
        <ManualRecordModal
          defaultBreakMinutes={settings.defaultBreakMinutes}
          onClose={() => setShowAddModal(false)}
          onSave={(rec) => {
            onAddRecord(rec);
            setShowAddModal(false);
          }}
        />
      )}
    </div>
  );
}

function ManualRecordModal({
  defaultBreakMinutes,
  onClose,
  onSave,
}: {
  defaultBreakMinutes: number;
  onClose: () => void;
  onSave: (record: WorkRecord) => void;
}) {
  const [dateStr, setDateStr] = useState(() => todayLocalDateStr());
  const [startTime, setStartTime] = useState('08:30');
  const [endTime, setEndTime] = useState('17:30');
  const [isHoliday, setIsHoliday] = useState(() => isWeekend(todayLocalDateStr()));
  const [breakMinutes, setBreakMinutes] = useState(String(defaultBreakMinutes));
  const [memo, setMemo] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const startMs = localDateTimeToMillis(dateStr, sh || 0, sm || 0);
    let endMs = localDateTimeToMillis(dateStr, eh || 0, em || 0);
    // 자정 넘긴 익일 퇴근 지원
    if (endMs <= startMs) {
      endMs += 24 * 60 * 60 * 1000;
    }
    onSave({
      id: generateId(),
      rawStartEpochMillis: startMs,
      recognizedStartEpochMillis: startMs,
      endEpochMillis: endMs,
      isHoliday,
      breakMinutes: Math.max(0, Number(breakMinutes) || 0),
      memo: memo.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">근무 기록 수동 추가</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-400">근무 날짜</label>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => {
                setDateStr(e.target.value);
                setIsHoliday(isWeekend(e.target.value));
              }}
              className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400">인정 출근 시각</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400">퇴근 시각 (익일 자동)</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400">휴게 시간 (분)</label>
              <input
                type="number"
                inputMode="numeric"
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => setIsHoliday((v) => !v)}
                className={`w-full rounded-xl py-2.5 text-xs font-bold transition ${
                  isHoliday
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                    : 'bg-[#0b1120] text-slate-400 ring-1 ring-white/10'
                }`}
              >
                {isHoliday ? '휴일 근무 (1.5/2.0배)' : '평일 근무'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400">메모 (선택)</label>
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 특근, 야간 작업"
              className="mt-1 w-full rounded-xl bg-[#0b1120] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
            />
          </div>
        </div>

        <button
          type="submit"
          className="mt-4 w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400"
        >
          기록 저장
        </button>
      </form>
    </div>
  );
}
