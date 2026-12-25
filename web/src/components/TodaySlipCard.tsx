import { Fragment } from 'react';
import { todayLocalDateStr } from '../domain/calculator';
import { formatDurationKorean, formatTime, formatWon, formatWonPlain } from '../domain/formatters';
import type { PaySnapshot } from '../domain/paySnapshot';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export function formatKoreanDayLabel(millis: number): string {
  const d = new Date(millis);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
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

async function shareOrDownloadSlipImage(pay: PaySnapshot): Promise<void> {
  const { dayLabel, timeLabel, lines, net } = buildTodaySlip(pay);
  const w = 720;
  const h = 440 + lines.length * 56;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0f1115';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#181b21';
  ctx.beginPath();
  ctx.roundRect(32, 32, w - 64, h - 64, 28);
  ctx.fill();

  ctx.fillStyle = '#a3a9b5';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(`오늘 명세서 · ${dayLabel}`, 64, 92);
  if (timeLabel) {
    ctx.font = '400 19px system-ui, -apple-system, sans-serif';
    ctx.fillText(timeLabel, 64, 124);
  }

  let y = 186;
  for (const line of lines) {
    if (line.kind === 'sum') {
      ctx.strokeStyle = '#272b33';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(64, y - 28);
      ctx.lineTo(w - 64, y - 28);
      ctx.stroke();
    }
    ctx.fillStyle = line.kind === 'sum' ? '#f3f4f6' : '#a3a9b5';
    ctx.font = line.kind === 'sum' ? '700 24px system-ui, sans-serif' : '500 22px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${line.label}${line.estimate ? ' (예상)' : ''}`, 64, y);
    ctx.fillStyle = line.kind === 'deduction' ? '#f87171' : '#f3f4f6';
    ctx.textAlign = 'right';
    ctx.fillText(line.value, w - 64, y);
    y += 54;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#a3a9b5';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText('오늘 세후 합계', 64, h - 140);
  ctx.fillStyle = '#34d399';
  ctx.font = '800 54px system-ui, sans-serif';
  ctx.fillText(`${formatWonPlain(net)}원`, 64, h - 78);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const filename = `salary-slip-${todayLocalDateStr(pay.nowMillis)}.png`;
  if (typeof File === 'function' && typeof navigator !== 'undefined' && navigator.canShare) {
    const file = new File([blob], filename, { type: 'image/png' });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: '오늘 명세서' });
        return;
      } catch {
        // Fall back to direct download if share is dismissed or unsupported
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
        <button id="btn-save-slip-image" type="button" className="ds-btn2" onClick={() => void shareOrDownloadSlipImage(pay)}>카드 저장</button>
        <button id="btn-share-slip" type="button" className="ds-btn2" onClick={() => onShare(todaySlipText(pay))}>공유</button>
      </div>
    </section>
  );
}
