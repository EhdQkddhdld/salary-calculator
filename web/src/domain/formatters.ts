const wonFmt = new Intl.NumberFormat('ko-KR');

export function formatWon(value: number): string {
  return `${wonFmt.format(Math.round(value))}원`;
}

export function formatWonPlain(value: number): string {
  return wonFmt.format(Math.round(value));
}

export function formatKoreanWonReadable(amount: number): string {
  if (amount <= 0) return '';
  const eok = Math.floor(amount / 100_000_000);
  const man = Math.floor((amount % 100_000_000) / 10_000);
  const rest = Math.floor(amount % 10_000);
  const parts: string[] = [];
  if (eok > 0) parts.push(`${eok}억`);
  if (man > 0) parts.push(`${wonFmt.format(man)}만`);
  if (rest > 0) parts.push(wonFmt.format(rest));
  return `${parts.join(' ')}원`;
}

export function formatHours(hours: number): string {
  return `${hours.toFixed(2)}h`;
}

/** Readable work duration without decimal-hour mental arithmetic. */
export function formatDurationKorean(hours: number): string {
  const totalMinutes = Number.isFinite(hours) ? Math.max(0, Math.round(hours * 60)) : 0;
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!wholeHours) return `${minutes}분`;
  return minutes ? `${wholeHours}시간 ${minutes}분` : `${wholeHours}시간`;
}

export function formatTime(epochMillis: number): string {
  const d = new Date(epochMillis);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDateKorean(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  return `${m}/${d} (${days[dt.getDay()]})`;
}

export function formatPeriodLabel(startDate: string, endDate: string): string {
  const [sy, sm, sd] = startDate.split('-');
  const [ey, em, ed] = endDate.split('-');
  if (sy === ey) {
    return `${sy}.${sm}.${sd} ~ ${em}.${ed}`;
  }
  return `${sy}.${sm}.${sd} ~ ${ey}.${em}.${ed}`;
}

export function parseNumericInput(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}
