import {
  addDays, calculateLiveEarnings, calculatePeriodSummary, calculateRecordShift,
  floorToTen, getBillingPeriod, localDateFromMillis, parseLocalDate, recordDate,
} from './calculator';
import { getFixedBaseTotal, type ActiveSession, type BillingPeriod, type PeriodAdjustment, type SalarySettings, type WorkRecord } from './models';

const contains = (date: string, range: Pick<BillingPeriod, 'startDate' | 'endDate'>) =>
  date >= range.startDate && date <= range.endDate;

export function projectActiveRecord(active: ActiveSession, endEpochMillis: number, settings: SalarySettings): WorkRecord {
  return {
    ...active, id: 'live-preview', endEpochMillis, breakMinutes: settings.defaultBreakMinutes,
    scheduledBreakMinutes: settings.defaultBreakMinutes, memo: '',
  };
}

interface ValuedRecord {
  workDate: string;
  shift: ReturnType<typeof calculateRecordShift>;
  base: number;
  extra: number;
  gross: number;
}

// Records and settings are immutable app state. Do not rescan historical work every tick.
const valuesBySettings = new WeakMap<SalarySettings, WeakMap<WorkRecord, ValuedRecord>>();

export function valueRecord(record: WorkRecord, settings: SalarySettings): ValuedRecord {
  let values = valuesBySettings.get(settings);
  if (!values) {
    values = new WeakMap();
    valuesBySettings.set(settings, values);
  }
  const cached = values.get(record);
  if (cached) return cached;
  const shift = calculateRecordShift(record, settings, true);
  const base = Math.floor(shift.regularHours * settings.hourlyWage);
  const value = { workDate: recordDate(record), shift, base, extra: shift.totalExtraPay, gross: base + shift.totalExtraPay };
  values.set(record, value);
  return value;
}

function totalWork(values: ValuedRecord[]) {
  return values.reduce((a, v) => ({
    baseAccrued: a.baseAccrued + v.base,
    extraAccrued: a.extraAccrued + v.extra,
    hours: a.hours + v.shift.totalWorkedHours,
    overtime: a.overtime + Math.max(0, v.shift.totalWorkedHours - v.shift.regularHours),
  }), {baseAccrued: 0, extraAccrued: 0, hours: 0, overtime: 0});
}

/** Estimate the deductions for the scope shown: one shift, one week slice, or one billing period. */
function settle(
  work: ReturnType<typeof totalWork>,
  reference: ReturnType<typeof calculatePeriodSummary>,
  settings: SalarySettings,
  includeAdjustments: boolean,
) {
  const bonus = includeAdjustments ? reference.bonusAndExtraAllowance : 0;
  const extraDeduction = includeAdjustments ? reference.extraDeduction : 0;
  const gross = Math.floor(work.baseAccrued + work.extraAccrued + bonus);
  const nonTaxableBonus = includeAdjustments ? reference.nonTaxableBonuses : 0;
  const taxableGrossForRatio = Math.max(0, gross - nonTaxableBonus);
  const refTaxableForRatio = Math.max(0, reference.grossPay - reference.nonTaxableBonuses);
  const ratio = taxableGrossForRatio > 0 && refTaxableForRatio > 0
    ? Math.min(1, taxableGrossForRatio / Math.max(refTaxableForRatio, taxableGrossForRatio))
    : 0;
  const nonTaxableShare = nonTaxableBonus
    + (refTaxableForRatio > 0 ? settings.nonTaxableMonthly * ratio : 0);
  const taxableForEmpIns = Math.max(0, gross - nonTaxableShare);
  const incomeTax = floorToTen(reference.incomeTax * ratio);
  const localIncomeTax = floorToTen(reference.localIncomeTax * ratio);
  const healthBase = floorToTen(reference.healthInsuranceBase * ratio);
  const healthLtc = floorToTen(reference.healthInsuranceLongTerm * ratio);
  const nationalPension = floorToTen(reference.nationalPension * ratio);
  const employmentInsurance = floorToTen(taxableForEmpIns * settings.employmentInsuranceRate);
  const unionFee = floorToTen(reference.unionFee * ratio);
  const detailedDeduction = incomeTax + localIncomeTax + healthBase + healthLtc + nationalPension
    + employmentInsurance + unionFee + extraDeduction;
  // Apply the period proportions before flooring the displayed total to one won.
  // The detail rows retain their legacy ten-won display, with the remainder disclosed.
  const proportionalDeduction = (reference.incomeTax + reference.localIncomeTax + reference.healthInsuranceBase +
    reference.healthInsuranceLongTerm + reference.nationalPension + reference.unionFee) * ratio
    + taxableForEmpIns * settings.employmentInsuranceRate + extraDeduction;
  const netPay = Math.max(0, Math.floor(gross - proportionalDeduction));
  const totalDeduction = gross > proportionalDeduction ? gross - netPay : Math.ceil(proportionalDeduction);
  const detailRemainder = totalDeduction - detailedDeduction;
  return {...work, bonus, gross, incomeTax, localIncomeTax, healthBase, healthLtc, nationalPension,
    employmentInsurance, unionFee, extraDeduction, totalDeduction, detailRemainder, netPay};
}

export function createPaySnapshot(
  records: WorkRecord[], active: ActiveSession | null, settings: SalarySettings,
  adjustments: PeriodAdjustment[], nowMillis: number, activeEndMillis = nowMillis,
) {
  const today = localDateFromMillis(nowMillis);
  const currentPeriod = getBillingPeriod(today, settings.periodStartDay);
  const projected = active && activeEndMillis > active.recognizedStartEpochMillis ? projectActiveRecord(active, activeEndMillis, settings) : null;
  const actual = records.map(record => valueRecord(record, settings));
  const projectedValue = projected ? valueRecord(projected, settings) : null;
  const values = projectedValue ? [...actual, projectedValue] : actual;
  // Use the same representation for payroll whether the shift is live or has just been saved.
  const allRecords = [...records, ...(projected ? [projected] : [])].sort((a, b) =>
    b.recognizedStartEpochMillis - a.recognizedStartEpochMillis || b.endEpochMillis - a.endEpochMillis ||
    Number(b.isHoliday) - Number(a.isHoliday) || b.breakMinutes - a.breakMinutes ||
    (b.scheduledBreakMinutes ?? -1) - (a.scheduledBreakMinutes ?? -1));
  const references = new Map<string, ReturnType<typeof calculatePeriodSummary>>();
  const referenceFor = (period: BillingPeriod) => {
    const previous = references.get(period.key);
    if (previous) return previous;
    const next = calculatePeriodSummary(allRecords, period, settings, { adjustments, nowMillis });
    references.set(period.key, next);
    return next;
  };
  const periodAccrued = (period: BillingPeriod) => {
    const included = values.filter(v => contains(v.workDate, period));
    const work = totalWork(included);
    const fixedBaseTotal = getFixedBaseTotal(settings);
    const weekdays = countWeekdaysInPeriod(period);
    const regularDayUnits = included.reduce((sum, v) => {
      const denom = v.shift.scheduledRegularHours;
      return denom > 0 ? sum + v.shift.regularHours / denom : sum;
    }, 0);
    const baseAccrued = fixedBaseTotal > 0 && weekdays > 0
      ? Math.floor(fixedBaseTotal * Math.min(1, regularDayUnits / weekdays))
      : work.baseAccrued;
    const weightedOvertime = included.reduce((sum, v) => {
      const s = v.shift;
      return sum
        + (s.earlyOvertimeHours + s.weekdayOvertimeHours) * settings.overtimeMultiplier
        + s.holidayHours * settings.holidayMultiplier
        + s.holidayOvertimeHours * settings.holidayOvertimeMultiplier
        + s.nightHolidayHours * settings.nightAddMultiplier;
    }, 0);
    return { ...settle({ ...work, baseAccrued }, referenceFor(period), settings, true),
      weightedOvertime,
      days: new Set(included.map(v => v.workDate)).size,
      count: included.length,
    };
  };
  const shiftNet = (value: ValuedRecord) => {
    const reference = referenceFor(getBillingPeriod(value.workDate, settings.periodStartDay));
    return settle(totalWork([value]), reference, settings, false).netPay;
  };
  const liveMeta = active ? calculateLiveEarnings(active.recognizedStartEpochMillis, activeEndMillis, active.isHoliday, settings, projectedValue?.shift) : null;
  const todayLiveSnapshot = active && liveMeta ? {
    ...liveMeta, workDate: localDateFromMillis(active.recognizedStartEpochMillis),
    startMillis: active.recognizedStartEpochMillis,
    shift: projectedValue?.shift ?? null,
    net: projectedValue ? shiftNet(projectedValue) : 0,
  } : null;

  const weekday = (parseLocalDate(today).getDay() + 6) % 7;
  const startDate = addDays(today, -weekday);
  const endDate = addDays(startDate, 6);
  const workInWeek = values.filter(v => contains(v.workDate, { startDate, endDate }));
  // Weeks can span two payroll periods. Estimate each part with its own period's deductions.
  const weekGroups = new Map<string, ValuedRecord[]>();
  for (const value of workInWeek) {
    const key = getBillingPeriod(value.workDate, settings.periodStartDay).key;
    const group = weekGroups.get(key) ?? [];
    group.push(value);
    weekGroups.set(key, group);
  }
  const week = {
    ...totalWork(workInWeek), startDate, endDate,
    crossesPeriod: getBillingPeriod(startDate, settings.periodStartDay).key !==
      getBillingPeriod(endDate, settings.periodStartDay).key,
  };
  const weekPay = { gross: 0, netPay: 0 };
  for (const group of weekGroups.values()) {
    const result = settle(totalWork(group), referenceFor(getBillingPeriod(group[0].workDate, settings.periodStartDay)), settings, false);
    weekPay.gross += result.gross;
    weekPay.netPay += result.netPay;
  }
  const dailyValues = actual.filter(v => v.workDate === today);
  const dailyTotal = totalWork(dailyValues);
  // Read-only breakdown for the "오늘 명세서" card. Reuses the same per-shift settlement as shiftNet.
  const dailySlip = dailyValues.reduce((a, v) => {
    const s = settle(totalWork([v]), referenceFor(getBillingPeriod(v.workDate, settings.periodStartDay)), settings, false);
    const effectiveDed = Math.max(0, s.gross - s.netPay);
    const rawTax = s.incomeTax + s.localIncomeTax;
    const rawIns = s.healthBase + s.healthLtc + s.nationalPension + s.employmentInsurance;
    const rawOther = s.unionFee;
    let tax = Math.min(rawTax, effectiveDed);
    let other = Math.min(rawOther, Math.max(0, effectiveDed - tax));
    let insurance = 0;
    const remaining = Math.max(0, effectiveDed - tax - other);
    if (rawIns > 0) {
      insurance = remaining;
    } else if (remaining > 0) {
      if (tax > 0) tax += remaining;
      else other += remaining;
    }
    return {
      base: a.base + v.base,
      overtime: a.overtime + v.shift.overtimePay,
      nightHoliday: a.nightHoliday + v.shift.holidayAndNightPay,
      gross: a.gross + s.gross,
      tax: a.tax + tax,
      insurance: a.insurance + insurance,
      other: a.other + other,
      net: a.net + s.netPay,
    };
  }, {base: 0, overtime: 0, nightHoliday: 0, gross: 0, tax: 0, insurance: 0, other: 0, net: 0});
  const todayRecords = records.filter(r => recordDate(r) === today);
  return {
    previewClockOut: (end: number): ClockOutPayPreview => {
      const next = createPaySnapshot(records, active, settings, adjustments, nowMillis, end);
      return { shift: next.todayLiveSnapshot, week: next.week, month: next.currentAccrued };
    },
    today, nowMillis, todayLiveSnapshot, currentPeriod, periodAccrued,
    currentAccrued: periodAccrued(currentPeriod), week: {...week, ...weekPay},
    shiftNet,
    daily: { totalWorkedHours: dailyTotal.hours, dailyBasePay: dailyTotal.baseAccrued,
      extraPay: dailyTotal.extraAccrued, gross: dailyValues.reduce((a,v) => a + v.gross, 0),
      net: dailyValues.reduce((a,v) => a + shiftNet(v), 0),
      hasWork: dailyValues.length > 0,
      slip: dailySlip,
      firstStartMillis: todayRecords.length ? Math.min(...todayRecords.map(r => r.recognizedStartEpochMillis)) : null,
      lastEndMillis: todayRecords.length ? Math.max(...todayRecords.map(r => r.endEpochMillis)) : null },
  };
}
type ClockOutPayPreview = {
  shift: (ReturnType<typeof calculateLiveEarnings> & { net: number; shift: ValuedRecord['shift'] | null }) | null;
  week: { gross: number; netPay: number };
  month: { gross: number; netPay: number };
};
export type PaySnapshot = ReturnType<typeof createPaySnapshot>;

export function daysUntilClose(today: string, period: BillingPeriod) {
  const dateKey = (s: string) => Date.parse(s + 'T00:00:00Z');
  return Math.max(0, (dateKey(period.endDate) - dateKey(today)) / 86_400_000);
}

export function countWeekdaysInPeriod(period: Pick<BillingPeriod, 'startDate' | 'endDate'>): number {
  let count = 0;
  const cur = parseLocalDate(period.startDate);
  const end = parseLocalDate(period.endDate);
  while (cur <= end) {
    const dow = cur.getDay();
    if (dow !== 0 && dow !== 6) count += 1;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}
