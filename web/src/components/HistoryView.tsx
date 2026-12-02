import { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  calculateShift,
  calculateWeeklySummary,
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
import { type ActiveSession, type SalarySettings, type WorkRecord } from '../domain/models';
import { generateId } from '../storage/stateStore';
import { ConfirmModal, DecimalInput, ToggleSwitch } from './FormControls';

interface HistoryViewProps {
  settings: SalarySettings;
  records: WorkRecord[];
  activeSession: ActiveSession | null;
  onAddRecord: (record: WorkRecord) => void;
  onUpdateRecord: (record: WorkRecord) => void;
  onDeleteRecord: (id: string) => void;
}

export function HistoryView({
  settings,
  records,
  activeSession,
  onAddRecord,
  onUpdateRecord,
  onDeleteRecord,
}: HistoryViewProps) {
  const [periodOffset, setPeriodOffset] = useState(0);
  const [modalMode, setModalMode] = useState<null | { editing: WorkRecord | null }>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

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

  // 이번 주(월~일) 근무시간 / 주 52시간 한도 계산 (근무 중인 세션 포함)
  const weeklySummary = useMemo(
    () =>
      calculateWeeklySummary(todayStr, records, settings, {
        activeStartMillis: activeSession?.recognizedStartEpochMillis ?? null,
        activeIsHoliday: activeSession?.isHoliday ?? false,
        nowMillis: Date.now(),
      }),
    [todayStr, records, settings, activeSession],
  );

  const weeklyHours = weeklySummary.totalWorkedHours;
  const weeklyLimit = 52;
  const weeklyPct = Math.min(100, Math.round((weeklyHours / weeklyLimit) * 100));
  const weeklyRemaining = Math.max(0, weeklyLimit - weeklyHours);
  const weeklyOver = Math.max(0, weeklyHours - weeklyLimit);
  const weeklyBarColor =
    weeklyHours >= 50
      ? 'bg-rose-500'
      : weeklyHours >= 44
        ? 'bg-amber-400'
        : 'bg-emerald-500';
  const weeklyTextColor =
    weeklyHours >= 50
      ? 'text-rose-400'
      : weeklyHours >= 44
        ? 'text-amber-300'
        : 'text-emerald-400';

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
            <div className="text-[11px] font-bold">이번 달</div>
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

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#0b1120] p-2.5">
            <div className="text-[10px] text-slate-400">기록 수</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-white">
              {periodRecords.length}건
            </div>
          </div>
          <div className="rounded-xl bg-[#0b1120] p-2.5">
            <div className="text-[10px] text-slate-400">기간 실근무</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-sky-300">
              {formatHours(totals.totalHours)}
            </div>
          </div>
          <div className="rounded-xl bg-[#0b1120] p-2.5">
            <div className="text-[10px] text-slate-400">기간 수당</div>
            <div className="mt-0.5 tabular-nums text-sm font-bold text-emerald-400">
              {formatWon(totals.totalExtraPay)}
            </div>
          </div>
        </div>

        {/* 주 52시간 한도 트래커 (월~일) */}
        <div
          id="weekly-52h-card"
          className="mt-2.5 rounded-xl bg-[#0b1120] p-3 ring-1 ring-white/6"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-300">
              이번 주 근무 ({weeklySummary.weekStart.slice(5)}~{weeklySummary.weekEnd.slice(5)})
            </span>
            <span className={`tabular-nums font-extrabold ${weeklyTextColor}`}>
              {formatHours(weeklyHours)} / {weeklyLimit}h
            </span>
          </div>
          <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${weeklyBarColor}`}
              style={{ width: `${weeklyPct}%` }}
            />
            {/* 법정 기본 40시간 기준선 */}
            <div
              title="법정 기본 40시간"
              className="absolute bottom-0 top-0 w-0.5 bg-white/35"
              style={{ left: `${(40 / 52) * 100}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between tabular-nums text-[10px] text-slate-400">
            <span>기본 40h · 연장 한도 12h</span>
            <span className={weeklyOver > 0 ? 'font-bold text-rose-400' : 'text-slate-300'}>
              {weeklyOver > 0
                ? `52시간 ${formatHours(weeklyOver)} 초과`
                : `남은 한도 ${formatHours(weeklyRemaining)}`}
            </span>
          </div>
        </div>

        <button
          id="btn-add-manual-record"
          type="button"
          onClick={() => setModalMode({ editing: null })}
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
                  <div className="flex items-center gap-1">
                    <span className="mr-1 tabular-nums text-sm font-bold text-emerald-400">
                      +{formatWon(b.totalExtraPay)}
                    </span>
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
          settings={settings}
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

function RecordFormModal({
  initial,
  settings,
  onClose,
  onSave,
}: {
  initial: WorkRecord | null;
  settings: SalarySettings;
  onClose: () => void;
  onSave: (record: WorkRecord) => void;
}) {
  const [dateStr, setDateStr] = useState(() =>
    initial ? recordDate(initial) : todayLocalDateStr(),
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
  const [memo, setMemo] = useState(() => initial?.memo ?? '');

  const previewShift = useMemo(() => {
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const startMs = localDateTimeToMillis(dateStr, sh || 0, sm || 0);
    let endMs = localDateTimeToMillis(dateStr, eh || 0, em || 0);
    if (endMs <= startMs) endMs += 24 * 60 * 60 * 1000;
    return calculateShift(startMs, endMs, isHoliday, Math.max(0, Math.trunc(breakMinutes)), settings);
  }, [dateStr, startTime, endTime, isHoliday, breakMinutes, settings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const startMs = localDateTimeToMillis(dateStr, sh || 0, sm || 0);
    let endMs = localDateTimeToMillis(dateStr, eh || 0, em || 0);
    if (endMs <= startMs) {
      endMs += 24 * 60 * 60 * 1000;
    }
    onSave({
      id: initial?.id ?? generateId(),
      rawStartEpochMillis: initial ? initial.rawStartEpochMillis : startMs,
      recognizedStartEpochMillis: startMs,
      endEpochMillis: endMs,
      isHoliday,
      breakMinutes: Math.max(0, Math.trunc(breakMinutes)),
      memo: memo.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
      <form
        onSubmit={handleSubmit}
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#111827] p-5 ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">
            {initial ? '근무 기록 수정' : '근무 기록 수동 추가'}
          </h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400">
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

          <ToggleSwitch
            label="휴일 근무 적용"
            description="주말·공휴일 1.5배 / 8h 초과 2.0배"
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

          {/* 실시간 계산 미리보기 */}
          <div className="flex items-center justify-between rounded-xl bg-[#0b1120] px-3.5 py-2.5 text-xs ring-1 ring-white/8 tabular-nums">
            <span className="text-slate-400">
              예상 실근무 <strong className="text-slate-100">{formatHours(previewShift.totalWorkedHours)}</strong>
              {previewShift.nightHolidayHours > 0
                ? ` · 야간 ${formatHours(previewShift.nightHolidayHours)}`
                : ''}
            </span>
            <span className="font-bold text-emerald-400">
              수당 +{formatWon(previewShift.totalExtraPay)}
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
