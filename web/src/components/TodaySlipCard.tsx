import { Fragment } from 'react';
import { formatDurationKorean, formatTime, formatWon, formatWonPlain } from '../domain/formatters';
import type { PaySnapshot } from '../domain/paySnapshot';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export function formatKoreanDayLabel(millis: number): string {
  const d = new Date(millis);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
}

const minus = (value: number) => (value > 0 ? `−${formatWon(value)}` : formatWon(0));

export interface TodaySlipLine {
  label: string;
  value: string;
  kind: 'pay' | 'sum' | 'deduction';
  estimate?: boolean;
}

/** Lines of "오늘 명세서", shared by the card and its plain-text share. */
export function buildTodaySlip(pay: PaySnapshot) {
  const { daily } = pay;
  const slip = daily.slip;
  const start = daily.firstStartMillis;
  const end = daily.lastEndMillis;
  const dayLabel = formatKoreanDayLabel(start ?? pay.nowMillis);
  const timeLabel = start !== null && end !== null
    ? `출근 ${formatTime(start)} → 퇴근 ${formatTime(end)} · ${formatDurationKorean(daily.totalWorkedHours)}`
    : '';
  const lines: TodaySlipLine[] = [
    { label: '기본', value: formatWon(slip.base), kind: 'pay' },
    ...(slip.overtime > 0 ? [{ label: '연장', value: formatWon(slip.overtime), kind: 'pay' as const }] : []),
    // Night and holiday pay are one value in the calculator (holidayAndNightPay). Hidden when 0.
    ...(slip.nightHoliday > 0 ? [{ label: '야간 · 휴일', value: formatWon(slip.nightHoliday), kind: 'pay' as const }] : []),
    { label: '세전 합계', value: formatWon(slip.gross), kind: 'sum' },
    { label: '소득세 · 지방소득세', value: minus(slip.tax), kind: 'deduction', estimate: true },
    { label: '4대보험', value: minus(slip.insurance), kind: 'deduction', estimate: true },
    ...(slip.other > 0 ? [{ label: '회비 · 고정공제', value: minus(slip.other), kind: 'deduction' as const, estimate: true }] : []),
  ];
  return { dayLabel, timeLabel, lines, net: slip.net };
}

/** Temporary plain-text format (spec 6). The final wording is still an open decision. */
export function todaySlipText(pay: PaySnapshot): string {
  const { dayLabel, timeLabel, lines, net } = buildTodaySlip(pay);
  return [
    `오늘 명세서 · ${dayLabel}`,
    ...(timeLabel ? [timeLabel] : []),
    ...lines.map((l) => `${l.label}${l.estimate ? ' (예상)' : ''} ${l.value}`),
    `오늘 세후 합계 ${formatWon(net)}`,
  ].join('\n');
}

export function TodaySlipCard({
  pay,
  inPane = false,
  onShare,
  onClose,
}: {
  pay: PaySnapshot;
  inPane?: boolean;
  onShare: (text: string) => void;
  onClose?: () => void;
}) {
  const { dayLabel, timeLabel, lines, net } = buildTodaySlip(pay);
  const sumIndex = lines.findIndex((l) => l.kind === 'sum');
  return (
    <section id="today-slip" aria-label="오늘 명세서">
      <div className="ds-slip-head ds-tnum">{dayLabel}{timeLabel ? ` · ${timeLabel}` : ''}</div>
      {!inPane && <h2 className="ds-title mt-0.5">오늘 명세서</h2>}
      <div className="ds-slip">
        {lines.map((line, i) => (
          <Fragment key={line.label}>
            {i === sumIndex && <div className="ds-dash" />}
            <div className="ds-row" style={i === sumIndex - 1 ? { borderBottom: 0 } : undefined}>
              <span className={line.kind === 'sum' ? 'font-bold' : undefined}>
                {line.label}
                {line.estimate && <span className="ds-cap"> (예상)</span>}
              </span>
              <span className={`ds-v${line.kind === 'deduction' ? '' : ' ds-amt'}`}>{line.value}</span>
            </div>
          </Fragment>
        ))}
      </div>
      <div className="ds-lbl mt-6">오늘 세후 합계</div>
      <div id="today-slip-net" className={`ds-hero ${inPane ? 'ds-hero-40' : 'ds-hero-48'}`}>
        {formatWonPlain(net)}<span className="ds-u">원</span>
      </div>
      <p className="ds-cap mt-2">공제는 이번 정산 기준 비례 예상액이에요.</p>
      <div className="ds-share">
        {onClose && (
          <button type="button" className="ds-btn2" onClick={onClose}>홈으로</button>
        )}
        <button id="btn-share-slip" type="button" className="ds-btn2" onClick={() => onShare(todaySlipText(pay))}>공유</button>
      </div>
    </section>
  );
}
