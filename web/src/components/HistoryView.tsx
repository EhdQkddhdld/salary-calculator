import { useBackOverlay } from './backNavigation';
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  addDays,
  addMonths,
  calculateRecordShift,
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
  formatWonPlain,
} from '../domain/formatters';
import {
  type LeaveType,
  type PeriodAdjustment,
  type SalarySettings,
  type WorkRecord,
  getRecordedBreakSchedule,
  getRegularHoursPerDay,
} from '../domain/models';
import { generateId } from '../storage/stateStore';
import { ConfirmModal, DecimalInput, MoneyInput, ToggleSwitch } from './FormControls';
import { daysUntilClose, valueRecord, type PaySnapshot } from '../domain/paySnapshot';
import { getFixedBaseTotal } from '../domain/models';
import { PayDisplayToggle } from './PayDisplayToggle';
import { findWorkRecordConflict, workRecordConflictMessage } from '../domain/workRecordValidation';

interface HistoryViewProps {
  showAfterTax: boolean;
  onShowAfterTaxChange: (value: boolean) => void;
  settings: SalarySettings;
  records: WorkRecord[];
  adjustments: PeriodAdjustment[];
  pay: PaySnapshot;
  onAddAdjustment: (adj: PeriodAdjustment) => void;
  onDeleteAdjustment: (id: string) => void;
  onOpenWizard: () => void;
  onAddRecord: (record: WorkRecord) => boolean | void;
  onUpdateRecord: (record: WorkRecord) => boolean | void;
  onDeleteRecord: (id: string) => void;
}

export function HistoryView({
  showAfterTax,
  onShowAfterTaxChange,
  settings,
  records,
  adjustments,
  pay,
  onAddAdjustment,
  onDeleteAdjustment,
  onOpenWizard,
  onAddRecord,
  onUpdateRecord,
  onDeleteRecord,
}: HistoryViewProps) {
  const [periodOffset, setPeriodOffset] = useState(0);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => todayLocalDateStr().slice(0, 7) + '-01');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<null | { editing: WorkRecord | null }>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const [showDetails, setShowDetails] = useState(false);
  const [deletedAdjustment, setDeletedAdjustment] = useState<PeriodAdjustment | null>(null);
  const [showAdjModal, setShowAdjModal] = useState(false);
  const todayStr = pay.today;
  const period = useMemo(
    () => getBillingPeriod(todayStr, settings.periodStartDay, periodOffset),
    [todayStr, settings.periodStartDay, periodOffset],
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

  const trendMonths = useMemo(() => {
    const list: Array<{ offset: number; key: string; label: string; amount: number }> = [];
    for (let i = 5; i >= 0; i -= 1) {
      const offset = periodOffset - i;
      const p = getBillingPeriod(todayStr, settings.periodStartDay, offset);
      const acc = offset === 0 ? pay.currentAccrued : pay.periodAccrued(p);
      const amount = showAfterTax ? acc.netPay : acc.gross;
      const monthNum = Number(p.endDate.slice(5, 7));
      list.push({ offset, key: p.key, label: `${monthNum}월`, amount });
    }
    const max = Math.max(1, ...list.map((m) => m.amount));
    return list.map((m) => ({ ...m, pct: Math.max(8, Math.round((m.amount / max) * 100)) }));
  }, [periodOffset, todayStr, settings.periodStartDay, pay, showAfterTax]);
  const periodAccrued = periodOffset === 0 ? pay.currentAccrued : pay.periodAccrued(period);
  const live = pay.todayLiveSnapshot;
  const liveVisible = live && live.workDate >= period.startDate && live.workDate <= period.endDate
    && (!selectedDate || live.workDate === selectedDate);
  const closeDays = daysUntilClose(todayStr, period);
  const netRatioPct = periodAccrued.gross > 0 ? Math.round(100 * periodAccrued.netPay / periodAccrued.gross) : 0;
  const dedRatioPct = periodAccrued.gross > 0 ? 100 - netRatioPct : 0;
  const periodAdjustments = adjustments.filter(a => a.periodKey === period.key);
  const handleQuickBonus = (ratio: number, label: string) => {
    const fixed = getFixedBaseTotal(settings);
    if (fixed <= 0) return onOpenWizard();
    onAddAdjustment({id: generateId(), periodKey: period.key, label, amount: Math.round(fixed * ratio), isTaxable: true});
  };

  return (
    <div className="space-y-4">
      <section>
        {/* 이번 정산 / 지난 정산 글자 탭 */}
        <div className="ds-tabs2">
          <button type="button" aria-pressed={periodOffset === 0} onClick={() => changePeriod(0)}>이번 정산</button>
          <button type="button" aria-pressed={periodOffset === -1} onClick={() => changePeriod(-1)}>지난 정산</button>
        </div>

        <div className="ds-stepper mt-2">
          <button
            type="button"
            aria-label="이전 정산 기간"
            onClick={() => changePeriod(periodOffset - 1)}
          >
            ‹
          </button>
          <span className="ds-tnum ds-t2">{formatPeriodLabel(period.startDate, period.endDate)}</span>
          <button
            type="button"
            aria-label="다음 정산 기간"
            onClick={() => changePeriod(periodOffset + 1)}
          >
            ›
          </button>
        </div>

        <div className="ds-rowflex mt-2">
          <h2 className="ds-lbl">{showAfterTax ? '정산 누적 예상 실수령액' : '정산 누적 예상액'}</h2>
          <PayDisplayToggle idPrefix="btn-history-pay" showAfterTax={showAfterTax} onShowAfterTaxChange={onShowAfterTaxChange} />
        </div>
        {/* 주인공 금액: 48px 800 (오른쪽 창 40px) */}
        <div id="history-month-pay" className="ds-hero ds-hero-48">
          {formatWonPlain(showAfterTax ? periodAccrued.netPay : periodAccrued.gross)}<span className="ds-u">원</span>
        </div>
        <p className="ds-t2 ds-tnum mt-2 text-[15px] leading-snug">
          {periodOffset === 0 && (
            <>
              <span>{closeDays === 0 ? '오늘 마감' : `마감 D-${closeDays}`}</span>
              <span> · </span>
            </>
          )}
          <span className="ds-tag-leave">{periodAccrued.days}일</span>
          <span> · </span>
          <span className="ds-tag-early">{formatDurationKorean(periodAccrued.hours)}</span>
          <span> · </span>
          <span className="ds-tag-ot whitespace-nowrap">
            OT {formatDurationKorean(periodAccrued.overtime)}
            {periodAccrued.weightedOvertime > 0 && (
              <span className="ml-1 text-[13px] opacity-85">
                ({Number(periodAccrued.weightedOvertime.toFixed(2))}h)
              </span>
            )}
          </span>
        </p>
        {periodAccrued.gross > 0 && (
          <>
            <div className="ds-bar mt-4">
              <i style={{ width: `${netRatioPct}%` }} />
              {dedRatioPct > 0 && <i className="ds-bar-ded" style={{ width: `${dedRatioPct}%` }} />}
            </div>
            <div className="ds-rowflex ds-cap ds-tnum mt-2">
              <span>실수령 {netRatioPct}%</span>
              <span className={dedRatioPct > 0 ? 'ds-ded' : undefined}>공제 {dedRatioPct}%</span>
            </div>
          </>
        )}
        <div className="mt-4">
          <div className="ds-row">
            <span>누적 급여 (세전)</span>
            <span className="ds-v ds-amt">{formatWon(periodAccrued.gross)}</span>
          </div>
          <div className="ds-row">
            <span>예상 세금 · 공제</span>
            <span className="ds-v">{periodAccrued.totalDeduction > 0 ? `−${formatWon(periodAccrued.totalDeduction)}` : '0원'}</span>
          </div>
        </div>

        {/* 누적 지급·비례 공제 세부 명세 아코디언 토글 */}
        <div className="pt-4">
          <div className="ds-rowflex">
            <span className="ds-lbl">최근 6개월 {showAfterTax ? '실수령' : '세전'} 추이</span>
            <span className="ds-cap ds-tnum">{trendMonths[trendMonths.length - 1]?.label} 기준</span>
          </div>
          <div className="ds-trend" role="list" aria-label="최근 6개월 급여 추이">
            {trendMonths.map((m) => (
              <button
                key={m.key}
                type="button"
                aria-current={m.offset === periodOffset ? 'true' : undefined}
                onClick={() => changePeriod(m.offset)}
                className="ds-trend-col"
                title={`${m.label} ${formatWon(m.amount)}`}
              >
                <div className="ds-trend-bar-wrap">
                  <div className="ds-trend-bar" style={{ height: `${m.pct}%` }} />
                </div>
                <span className="ds-trend-lbl">{m.label}</span>
              </button>
            ))}
          </div>
        </div>

        <button
          id="btn-toggle-payslip-details"
          aria-expanded={showDetails}
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          className="ds-row"
        >
          <span className="ds-lbl">누적 지급 · 비례 공제 상세 {showDetails ? '접기' : '펼치기'}</span>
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
                label={getFixedBaseTotal(settings) > 0 ? "누적 기본급 (주휴·고정급 일할)" : "누적 기본급 (실근무 기준)"}
                value={formatWon(periodAccrued.baseAccrued)}
              />
              <SummaryLine
                label="누적 연장·휴일·야간 수당"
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
              <span className="text-caption text-slate-400">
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
              {periodAccrued.detailRemainder > 0 && (
                <SummaryLine label="원 단위 공제 차이 (항목별 10원 미만 합계)" value={formatWon(periodAccrued.detailRemainder)} />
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
      <details className="group border-b border-[var(--line)] pb-2">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 text-base text-[var(--text)]">
          <span>기간 상여 · 기타 수당/공제 <span className="ds-t2">{periodAdjustments.length}건</span></span>
          <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
        </summary>
        <div className="mt-2 flex justify-end">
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
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-200">{adj.label}</div>
                  <div className="text-caption text-slate-400">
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
                      adj.amount >= 0 ? 'text-[var(--text)]' : 'text-[var(--text2)]'
                    }`}
                  >
                    {adj.amount >= 0 ? `+${formatWon(adj.amount)}` : `−${formatWon(-adj.amount)}`}
                  </span>
                  <button
                    type="button"
                    aria-label="항목 삭제"
                    onClick={() => {
                      setDeletedAdjustment(adj);
                      onDeleteAdjustment(adj.id);
                    }}
                    className="grid size-11 place-items-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {deletedAdjustment?.periodKey === period.key && (
          <div role="status" className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-300">
            <span>{deletedAdjustment.label} 삭제됨</span>
            <button type="button" className="min-h-11 shrink-0 px-2 font-bold text-sky-300" onClick={() => {
              onAddAdjustment(deletedAdjustment);
              setDeletedAdjustment(null);
            }}>실행 취소</button>
          </div>
        )}
      </details>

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

      <div className="ds-rowflex !mt-6">
        <span className="ds-lbl">근무 기록</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-expanded={calendarOpen}
            aria-controls="history-calendar"
            onClick={() => {
              setCalendarOpen(!calendarOpen);
              setSelectedDate(null);
            }}
            className={`inline-flex min-h-11 items-center rounded-lg border px-2.5 py-1 text-[13px] font-semibold transition ${
              calendarOpen
                ? 'border-[var(--accent)]/60 bg-[var(--accent)]/12 text-[var(--accent)]'
                : 'border-white/15 bg-[var(--surface)] text-[var(--text)] hover:border-white/25'
            }`}
          >
            {calendarOpen ? '달력 접기' : '달력 보기'}
          </button>
          <button
            id="btn-add-manual-record"
            type="button"
            onClick={() => setModalMode({ editing: null })}
            className="inline-flex min-h-11 items-center rounded-lg border border-[var(--accent)]/45 bg-[var(--accent)]/12 px-2.5 py-1 text-[13px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)]/20"
          >
            근무 기록 수동 추가
          </button>
        </div>
      </div>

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

      <div className="!mt-0 border-t border-[var(--line)]">
      {liveVisible && (
        <article id="history-live-shift" className="ds-row">
          <div className="min-w-0">
            <span className="ds-acc ds-b">{formatDateKorean(live.workDate)} 근무 중</span>
            <span className="ds-sub ds-tnum">출근 {formatTime(live.startMillis)} · {live.timerText}</span>
          </div>
          <span className="ds-v ds-amt">{formatWon(showAfterTax ? live.net : live.totalLiveWon)}</span>
        </article>
      )}
      {visibleRecords.length === 0 && !liveVisible ? (
        <div className="px-4 py-10 text-center text-sm text-[var(--text2)]">
          {selectedDate ? '선택한 날짜에 근무 기록이 없습니다.' : (
            <>
              이 정산 기간에 저장된 근무 기록이 없습니다.
              <br />
              홈에서 출퇴근을 기록하거나 위 버튼으로 수동 추가해 주세요.
            </>
          )}
        </div>
      ) : (
        <ul>
          {visibleRecords.map((rec) => {
            const valued = valueRecord(rec, settings);
            const b = valued.shift;
            const dateStr = recordDate(rec);
            const endDateStr = localDateFromMillis(rec.endEpochMillis);
            const shiftGross = valued.gross;
            const shiftNet = pay.shiftNet(valued);
            const totalWeekdayOt = b.earlyOvertimeHours + b.weekdayOvertimeHours;
            const taggedParts: Array<{ text: string; cls: string }> = [
              totalWeekdayOt > 0 ? { text: `총 연장 ${formatHours(totalWeekdayOt)}`, cls: 'ds-tag-ot' } : null,
              b.earlyOvertimeHours > 0 ? { text: `조출 ${formatHours(b.earlyOvertimeHours)}`, cls: 'ds-tag-early' } : null,
              b.holidayHours > 0 ? { text: `휴일 ${formatHours(b.holidayHours)}`, cls: 'ds-tag-holiday' } : null,
              b.holidayOvertimeHours > 0 ? { text: `휴일연장 ${formatHours(b.holidayOvertimeHours)}`, cls: 'ds-tag-hol-ot' } : null,
              b.nightHolidayHours > 0 ? { text: `야간 ${formatHours(b.nightHolidayHours)}`, cls: 'ds-tag-night' } : null,
            ].filter((x): x is { text: string; cls: string } => x !== null);
            return (
              <li key={rec.id} className="ds-row">
                <div className="min-w-0">
                  <span>
                    {formatDateKorean(dateStr)}
                    {rec.isHoliday && <span className="ds-cap ds-tag-holiday"> · 휴일</span>}
                    {rec.leaveType === 'annual' && <span className="ds-cap ds-tag-leave"> · 연차</span>}
                    {rec.leaveType === 'half_am' && <span className="ds-cap ds-tag-leave"> · 오전 반차</span>}
                    {rec.leaveType === 'half_pm' && <span className="ds-cap ds-tag-leave"> · 오후 반차</span>}
                  </span>
                  <span className="ds-sub ds-tnum">
                    출근 {formatTime(rec.recognizedStartEpochMillis)} →{' '}
                    {endDateStr !== dateStr && `${formatDateKorean(endDateStr)} `}
                    {formatTime(rec.endEpochMillis)} · {formatDurationKorean(b.totalWorkedHours)}
                  </span>
                  {taggedParts.length > 0 && (
                    <span className="ds-sub ds-tnum">
                      {taggedParts.map((part, idx) => (
                        <span key={part.text}>
                          {idx > 0 && <span className="ds-t2"> · </span>}
                          <span className={part.cls}>{part.text}</span>
                        </span>
                      ))}
                    </span>
                  )}
                  {rec.memo && <span className="ds-sub">{rec.memo}</span>}
                </div>
                <div className="flex shrink-0 items-center">
                  <span className="ds-v ds-amt" title={`${showAfterTax ? '세전' : '세후'} ${formatWon(showAfterTax ? shiftGross : shiftNet)}`}>
                    {formatWon(showAfterTax ? shiftNet : shiftGross)}
                  </span>
                  <button
                    type="button"
                    aria-label="기록 수정"
                    onClick={() => setModalMode({ editing: rec })}
                    className="grid size-11 place-items-center text-[var(--text2)]"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="기록 삭제"
                    onClick={() => setDeleteTargetId(rec.id)}
                    className="grid size-11 place-items-center text-[var(--text2)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      </div>

      {modalMode && (
        <RecordFormModal
          key={modalMode.editing?.id ?? 'new'}
          initial={modalMode.editing}
          initialDate={selectedDate ?? todayStr}
          records={records}
          settings={settings}
          shiftNet={pay.shiftNet}
          showAfterTax={showAfterTax}
          onClose={() => setModalMode(null)}
          onSave={(rec) => {
            const saved = modalMode.editing ? onUpdateRecord(rec) : onAddRecord(rec);
            if (saved !== false) setModalMode(null);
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
  const recordsByDate = new Map<string, { count: number; workedHours: number; overtimeHours: number; nightHours: number }>();
  for (const record of records) {
    const date = recordDate(record);
    if (date < monthStart || date >= nextMonthStart) continue;
    const shift = calculateRecordShift(record, settings);
    const day = recordsByDate.get(date) ?? { count: 0, workedHours: 0, overtimeHours: 0, nightHours: 0 };
    day.count++;
    day.workedHours += shift.totalWorkedHours;
    day.overtimeHours += Math.max(0, shift.totalWorkedHours - shift.regularHours);
    day.nightHours += shift.nightHolidayHours;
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
      className="space-y-3 rounded-2xl bg-[var(--bg)] p-3 ring-1 ring-white/8"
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
            <span className="text-amber-300">+ 총OT</span>
            <span className="ds-tag-night">야+ 야간</span>
          </span>
        )}
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {['일', '월', '화', '수', '목', '금', '토'].map((day) => (
          <span key={day} className="text-caption font-semibold text-slate-400">{day}</span>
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
          const nightLabel = work && work.nightHours > 0
            ? `야+${Number(work.nightHours.toFixed(2))}h`
            : '';
          const selected = date === selectedDate;
          let color = 'bg-[var(--surface)] text-slate-300';
          if (selected) color = 'bg-sky-400/20 text-sky-100 ring-1 ring-inset ring-sky-400';
          else if (date === today) color = 'bg-[var(--surface)] text-sky-200 ring-1 ring-inset ring-sky-400/40';
          else if (work) color = 'bg-emerald-500/10 text-emerald-200';
          return (
            <button
              key={date}
              type="button"
              aria-label={`${formatDateKorean(date)} 근무 기록 ${work?.count ?? 0}건${work ? ` · 실근무 ${workedLabel}` : ''}${overtimeLabel ? ` · 총 OT ${overtimeLabel}` : ''}${nightLabel ? ` · ${nightLabel}` : ''}`}
              aria-pressed={selected}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => onSelectDate(selected ? null : date)}
              className={`flex min-h-14 flex-col items-center rounded-lg px-0.5 py-1 text-caption font-semibold tabular-nums ${color}`}
            >
              <span>{Number(date.slice(8))}</span>
              <span className="whitespace-nowrap text-caption leading-tight text-emerald-300">{workedLabel}</span>
              <span className="whitespace-nowrap text-caption leading-tight text-amber-300">{overtimeLabel}</span>
              {nightLabel && <span className="whitespace-nowrap text-[11px] leading-tight ds-tag-night">{nightLabel}</span>}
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
  records,
  settings,
  shiftNet,
  showAfterTax,
  onClose,
  onSave,
}: {
  initial: WorkRecord | null;
  initialDate: string;
  records: readonly WorkRecord[];
  settings: SalarySettings;
  shiftNet: PaySnapshot['shiftNet'];
  showAfterTax: boolean;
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
  const initiallyNextDay = initial !== null && localDateFromMillis(initial.endEpochMillis) > recordDate(initial);
  const [endNextDay, setEndNextDay] = useState(initiallyNextDay);
  const [leaveType, setLeaveType] = useState<LeaveType>(() => initial?.leaveType ?? 'none');
  const [isHoliday, setIsHoliday] = useState(() =>
    initial ? initial.isHoliday : isWeekend(initialDate),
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

  const { startMs, endMs, endDate, timeError } = useMemo(() => {
    if (
      initial && dateStr === recordDate(initial)
      && startTime === formatTime(initial.recognizedStartEpochMillis)
      && endTime === formatTime(initial.endEpochMillis)
      && endNextDay === initiallyNextDay
    ) {
      // A legacy 0h/reversed/overnight record may be edited without altering its timestamps.
      return {
        startMs: initial.recognizedStartEpochMillis,
        endMs: initial.endEpochMillis,
        endDate: localDateFromMillis(initial.endEpochMillis),
        timeError: null,
      };
    }

    if (!dateStr || !startTime || !endTime) {
      return { startMs: NaN, endMs: NaN, endDate: '', timeError: null };
    }

    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const endDate = endNextDay ? addDays(dateStr, 1) : dateStr;
    const startMs = localDateTimeToMillis(dateStr, sh, sm);
    const endMs = localDateTimeToMillis(endDate, eh, em);
    const timeError = endMs < startMs
      ? '당일 퇴근 시각이 출근 시각보다 빨라요. 다음 날 퇴근이면 ‘익일 퇴근’을 켜 주세요.'
      : endNextDay && eh * 60 + em > sh * 60 + sm
        ? '익일 퇴근으로 24시간을 넘길 수 없어요. 퇴근 시각을 확인해 주세요.'
        : null;
    return { startMs, endMs, endDate, timeError };
  }, [initial, dateStr, startTime, endTime, endNextDay, initiallyNextDay]);

  const conflict = useMemo(
    () => !timeError && Number.isFinite(startMs) && Number.isFinite(endMs)
      ? findWorkRecordConflict({ recognizedStartEpochMillis: startMs, endEpochMillis: endMs }, records, initial?.id)
      : null,
    [timeError, startMs, endMs, records, initial?.id],
  );
  const rawShiftMinutes = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
    ? Math.floor((endMs - startMs) / 60_000)
    : 0;
  const breakError = !timeError && rawShiftMinutes >= 240 && draftBreakMinutes >= rawShiftMinutes
    ? '휴게시간이 총 체류시간 이상이에요. 휴게시간을 확인해 주세요.'
    : null;
  const saveError = timeError ?? breakError ?? (conflict ? workRecordConflictMessage(conflict) : null);

  const previewShift = useMemo(() => {
    if (saveError || !Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
    const valued = valueRecord({
      id: initial?.id ?? 'draft', rawStartEpochMillis: startMs, recognizedStartEpochMillis: startMs,
      endEpochMillis: endMs, isHoliday, breakMinutes: draftBreakMinutes, scheduledBreakMinutes, memo: '', leaveType,
    }, settings);
    return { b: valued.shift, gross: valued.gross, net: shiftNet(valued) };
  }, [saveError, startMs, endMs, isHoliday, draftBreakMinutes, settings, scheduledBreakMinutes, shiftNet, initial, leaveType]);

  const overlay = useBackOverlay(onClose);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewShift) return;
    onSave({
      id: initial?.id ?? generateId(),
      rawStartEpochMillis: initial ? initial.rawStartEpochMillis : startMs,
      recognizedStartEpochMillis: startMs,
      endEpochMillis: endMs,
      isHoliday,
      breakMinutes: draftBreakMinutes,
      scheduledBreakMinutes,
      memo: memo.trim(),
      leaveType,
    });
  };

  return (
    <div ref={overlay} className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-form-title"
        onSubmit={handleSubmit}
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--bg)] p-5 ring-1 ring-white/10"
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
            <label htmlFor="record-work-date" className="block text-caption font-medium text-slate-400">근무 날짜</label>
            <input
              id="record-work-date"
              type="date" required
              value={dateStr}
              onChange={(e) => {
                setDateStr(e.target.value);
                if (!initial && e.target.value) setIsHoliday(isWeekend(e.target.value));
              }}
              className="mt-1 w-full rounded-xl bg-[var(--surface)] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="record-start-time" className="block text-caption font-medium text-slate-400">출근 시각</label>
              <input
                id="record-start-time"
                aria-describedby={saveError ? 'record-form-error' : undefined}
                type="time" required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[var(--surface)] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
            </div>
            <div>
              <label htmlFor="record-end-time" className="block text-caption font-medium text-slate-400">퇴근 시각</label>
              <input
                id="record-end-time"
                aria-describedby={saveError ? 'record-form-error' : undefined}
                aria-invalid={saveError ? true : undefined}
                type="time" required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[var(--surface)] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
            </div>
          </div>

          <div id="record-end-next-day">
            <ToggleSwitch
              label="익일 퇴근"
              description={endNextDay && endDate
                ? `퇴근 날짜: ${formatDateKorean(endDate)}`
                : '퇴근이 다음 날이면 켜 주세요.'}
              checked={endNextDay}
              onChange={setEndNextDay}
            />
          </div>

          <DecimalInput
            label="휴게 시간 (분)"
            value={breakMinutes}
            onChange={setBreakMinutes}
            integerOnly
            suffix="분"
          />

          {initial && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 ring-1 ring-white/8">
              <span className="text-caption text-slate-300">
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

          <div>
            <span className="block text-caption font-medium text-slate-400">근무 구분 (연차 · 반차)</span>
            <div className="mt-1 grid grid-cols-4 gap-1.5">
              {([
                ['none', '일반 근무'],
                ['half_am', '오전 반차'],
                ['half_pm', '오후 반차'],
                ['annual', '연차'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={leaveType === value}
                  onClick={() => {
                    setLeaveType(value);
                    if (value === 'annual') setIsHoliday(false);
                  }}
                  className={`rounded-lg px-2 py-2 text-xs font-semibold ring-1 transition ${
                    leaveType === value
                      ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-400/60'
                      : 'bg-[var(--surface)] text-slate-300 ring-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <ToggleSwitch
            label="휴일 근무 적용"
            description={`휴일 ${settings.holidayMultiplier}배 / ${formatHours(getRegularHoursPerDay(settings, scheduledBreakMinutes))} 초과 ${settings.holidayOvertimeMultiplier}배`}
            checked={isHoliday}
            onChange={setIsHoliday}
          />

          <div>
            <label htmlFor="record-memo" className="block text-caption font-medium text-slate-400">메모 (선택)</label>
            <input
              id="record-memo"
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 특근, 야간 작업"
              className="mt-1 w-full rounded-xl bg-[var(--surface)] px-3 py-2.5 text-sm text-white ring-1 ring-white/10"
            />
          </div>
          {previewShift ? <>
          <p aria-live="polite" className="text-xs tabular-nums text-slate-300">
            {isHoliday
              ? `휴일 ${formatHours(previewShift.b.holidayHours)} · 휴일 연장 ${formatHours(previewShift.b.holidayOvertimeHours)}`
              : `정규 ${formatHours(previewShift.b.regularHours)} · OT ${formatHours(previewShift.b.earlyOvertimeHours + previewShift.b.weekdayOvertimeHours)}`}
          </p>

          {/* 실시간 계산 미리보기 (세후 총급여) */}
          <div className="flex items-center justify-between rounded-xl bg-[var(--surface)] px-3.5 py-2.5 text-xs ring-1 ring-white/8 tabular-nums">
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
                {showAfterTax ? '세후' : '세전'} {formatWon(showAfterTax ? previewShift.net : previewShift.gross)}
              </strong>
              <span className="ml-1.5 text-caption text-slate-400">
                ({showAfterTax ? '세전' : '세후'} {formatWon(showAfterTax ? previewShift.gross : previewShift.net)})
              </span>
            </span>
          </div>
          </> : saveError ? (
            <p id="record-form-error" role="alert" className="text-sm text-amber-300">{saveError}</p>
          ) : <p role="status" className="text-sm text-amber-300">{!dateStr ? '근무 날짜' : !startTime ? '출근 시각' : '퇴근 시각'}을 입력해 주세요.</p>}
        </div>

        <button
          type="submit"
          disabled={!previewShift}
          className="mt-4 w-full rounded-xl bg-emerald-500 py-3 disabled:opacity-50 text-sm font-bold text-slate-950 hover:bg-emerald-400"
        >
          {initial ? '수정 내용 저장' : '기록 저장'}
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
      <span className="text-slate-400">{label}</span>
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

  const overlay = useBackOverlay(onClose);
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
    <div ref={overlay} className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
      <form
        role="dialog"
        aria-modal="true"
        aria-label="기간 상여 · 수당 / 공제 추가"
        onSubmit={handleSubmit}
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--bg)] p-5 ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">기간 상여 · 수당 / 공제 추가</h3>
          <button type="button" aria-label="닫기" onClick={onClose} className="rounded-lg p-1 text-slate-400">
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
            <label className="block text-caption font-medium text-slate-400">항목명</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={kind === 'allowance' ? '예: 성과급, 식대 보조' : '예: 경조사비, 사우회비'}
              className="mt-1 w-full rounded-xl bg-[var(--surface)] px-3 py-2.5 text-sm text-white ring-1 ring-white/10 focus:outline-none focus:ring-sky-400"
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
