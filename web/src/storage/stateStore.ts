import {
  type ActiveSession,
  type AppStateSnapshot,
  type PeriodAdjustment,
  type SalarySettings,
  type WorkRecord,
  createDefaultSalarySettings,
} from '../domain/models';

const STORAGE_KEY = 'salary_calculator_hybrid_state_v2';
export const WIZARD_DRAFT_KEY = 'salary_calculator_wizard_draft_v1';

export type LocationMode = 'AUTO_IN_PROMPT_OUT' | 'PROMPT_BOTH';

export interface LocationBridgeStatus {
  enabled: boolean;
  mode: LocationMode;
  latitude: number;
  longitude: number;
  hasWorkplace: boolean;
  radiusMeters: number;
  clockInUnitMinutes: number;
  clockOutUnitMinutes: number;
  notifyOnAutoClockIn: boolean;
  notifyOnExit: boolean;
  skipLunchExit: boolean;
  skipWeekendAndHoliday?: boolean;
  suppressedAutoClockInDate?: string;
  ongoingWorkNotification: boolean;
  fineGranted: boolean;
  backgroundGranted: boolean;
  notificationGranted: boolean;
  batteryOptimizationIgnored?: boolean;
  message?: string;
  workplaceCheckMessage?: string;
  geofenceRegistrationAt?: number;
  geofenceRegistrationMessage?: string;
  geofenceTransitionAt?: number;
  geofenceTransition?: 'enter' | 'exit';
  geofenceErrorAt?: number;
  geofenceErrorCode?: number;
}

export interface SalaryNativeBridgeApi {
  getState(): string;
  confirmGeofenceClockOut?(
    sessionStartMillis: number,
    exitMillis: number,
    selectedEndMillis: number,
    expectedRecognizedStartMillis: number,
  ): string;
  syncState(json: string): boolean;
  triggerWidgetRefresh(): void;
  getPayDisplayAfterTax?(): string;
  setPayDisplayAfterTax?(afterTax: boolean): boolean;
  shareBackupJson?(json: string, filename: string): boolean;
  shareText?(text: string, title: string): boolean;
  getAppInfo?(): string;
  getLocationConfig?(): string;
  saveLocationConfig?(json: string): boolean;
  suppressAutoClockInForDate?(isoDate: string): boolean;
  requestLocationPermissions?(): void;
  openBatteryOptimizationSettings?(): boolean;
  captureCurrentLocationAsWorkplace?(): void;
  checkWorkplaceDistance?(): void;
  getAttendanceNotificationText?(): string;
  saveAttendanceNotificationText?(json: string): boolean;
  sendTestExitNotification?(): boolean;
  getNotificationHistory?(): string;
  clearNotificationHistory?(): boolean;
}

declare global {
  interface Window {
    SalaryNativeBridge?: SalaryNativeBridgeApi;
    __onNativeStateUpdated?: (json: string) => void;
    __onLocationStatusUpdated?: (json: string) => void;
    salaryHandleBack?: () => import('../components/backNavigation').BackDecision;
    __openManualClockOutPrompt?: (sessionStartMillis?: number, referenceMillis?: number) => void;
  }
}

export function isAndroidBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.SalaryNativeBridge !== 'undefined';
}

export function supportsBreakBreakdown(): boolean {
  if (!isAndroidBridgeAvailable()) return true;
  try {
    return JSON.parse(window.SalaryNativeBridge?.getAppInfo?.() ?? '{}')?.breakBreakdownSupported === true;
  } catch {
    return false;
  }
}

export function createInitialAppState(): AppStateSnapshot {
  return {
    schemaVersion: 2,
    updatedAtMillis: 0,
    settings: createDefaultSalarySettings(),
    records: [],
    adjustments: [],
    activeSession: null,
  };
}

function clamp(val: number, minVal: number, maxVal: number): number {
  return Math.min(maxVal, Math.max(minVal, val));
}

function toNum(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function parseSettingsObject(obj: Record<string, unknown> | null | undefined): SalarySettings {
  const d = createDefaultSalarySettings();
  if (!obj || typeof obj !== 'object') return d;

  const baseSalary = Math.max(0, Math.round(toNum(obj.baseSalary, d.baseSalary)));
  const preservation = Math.max(
    0,
    Math.round(toNum(obj.preservationAllowance, d.preservationAllowance)),
  );
  const healthBase = Math.max(0, Math.round(toNum(obj.healthInsuranceBase, d.healthInsuranceBase)));
  const pension = Math.max(0, Math.round(toNum(obj.nationalPension, d.nationalPension)));
  const defaultConfigured = baseSalary + preservation > 0;
  const defaultBreakMinutes = Math.max(0, Math.trunc(toNum(obj.defaultBreakMinutes, d.defaultBreakMinutes)));
  const morningBreakMinutes = clamp(Math.trunc(toNum(obj.morningBreakMinutes, 0)), 0, defaultBreakMinutes);
  const afternoonBreakMinutes = clamp(
    Math.trunc(toNum(obj.afternoonBreakMinutes, 0)),
    0,
    defaultBreakMinutes - morningBreakMinutes,
  );
  const defaultAutoIns =
    typeof obj.useAutoInsurance === 'boolean'
      ? obj.useAutoInsurance
      : healthBase === 0 && pension === 0;

  return {
    isConfigured: toBool(obj.isConfigured, defaultConfigured),
    annualSalary: Math.max(0, Math.round(toNum(obj.annualSalary, d.annualSalary))),
    annualDivisor: clamp(Math.trunc(toNum(obj.annualDivisor, d.annualDivisor)), 1, 24),
    periodStartDay: clamp(Math.trunc(toNum(obj.periodStartDay, d.periodStartDay)), 1, 28),
    baseSalary,
    preservationAllowance: preservation,
    hourlyWage: Math.max(0, toNum(obj.hourlyWage, d.hourlyWage)),
    nonTaxableMonthly: Math.max(0, Math.round(toNum(obj.nonTaxableMonthly, d.nonTaxableMonthly))),
    regularStartHour: clamp(Math.trunc(toNum(obj.regularStartHour, d.regularStartHour)), 0, 23),
    regularStartMinute: clamp(
      Math.trunc(toNum(obj.regularStartMinute, d.regularStartMinute)),
      0,
      59,
    ),
    earlyDeadlineHour: clamp(Math.trunc(toNum(obj.earlyDeadlineHour, d.earlyDeadlineHour)), 0, 23),
    earlyDeadlineMinute: clamp(
      Math.trunc(toNum(obj.earlyDeadlineMinute, d.earlyDeadlineMinute)),
      0,
      59,
    ),
    regularHoursPerDay: Math.max(1, toNum(obj.regularHoursPerDay, d.regularHoursPerDay)),
    defaultBreakMinutes,
    morningBreakMinutes,
    afternoonBreakMinutes,
    useBreakWindow: toBool(obj.useBreakWindow, d.useBreakWindow ?? false),
    lunchStartHour: Math.round(clamp(toNum(obj.lunchStartHour, d.lunchStartHour ?? 12), 0, 23)),
    lunchStartMinute: Math.round(clamp(toNum(obj.lunchStartMinute, d.lunchStartMinute ?? 0), 0, 59)),
    lunchEndHour: Math.round(clamp(toNum(obj.lunchEndHour, d.lunchEndHour ?? 13), 0, 23)),
    lunchEndMinute: Math.round(clamp(toNum(obj.lunchEndMinute, d.lunchEndMinute ?? 0), 0, 59)),
    accentColor: typeof obj.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.accentColor.trim())
      ? obj.accentColor.trim().toLowerCase()
      : (d.accentColor ?? '#34d399'),
    secondaryTextColor: typeof obj.secondaryTextColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.secondaryTextColor.trim())
      ? obj.secondaryTextColor.trim().toLowerCase()
      : (d.secondaryTextColor ?? '#a3a9b5'),
    workingDaysPerMonthForDailyView: clamp(
      Math.trunc(toNum(obj.workingDaysPerMonthForDailyView, d.workingDaysPerMonthForDailyView)),
      1,
      31,
    ),
    enableClockInSnap: toBool(obj.enableClockInSnap, d.enableClockInSnap),
    clockInUnitMinutes: clamp(Math.trunc(toNum(obj.clockInUnitMinutes, d.clockInUnitMinutes)), 5, 60),
    clockOutUnitMinutes: clamp(Math.trunc(toNum(obj.clockOutUnitMinutes, d.clockOutUnitMinutes)), 5, 60),
    clockOutRangeMinutes: clamp(
      Math.trunc(toNum(obj.clockOutRangeMinutes, d.clockOutRangeMinutes)),
      15,
      180,
    ),
    promptOnManualClockOut: toBool(obj.promptOnManualClockOut, d.promptOnManualClockOut),
    overtimeMultiplier: Math.max(1, toNum(obj.overtimeMultiplier, d.overtimeMultiplier)),
    holidayMultiplier: Math.max(1, toNum(obj.holidayMultiplier, d.holidayMultiplier)),
    holidayOvertimeMultiplier: Math.max(
      1,
      toNum(obj.holidayOvertimeMultiplier, d.holidayOvertimeMultiplier),
    ),
    nightAddMultiplier: Math.max(0, toNum(obj.nightAddMultiplier, d.nightAddMultiplier)),
    nightStartHour: clamp(Math.trunc(toNum(obj.nightStartHour, d.nightStartHour)), 0, 23),
    nightEndHour: clamp(Math.trunc(toNum(obj.nightEndHour, d.nightEndHour)), 0, 23),
    useSimplifiedTaxTable: toBool(obj.useSimplifiedTaxTable, d.useSimplifiedTaxTable),
    dependentsCount: clamp(Math.trunc(toNum(obj.dependentsCount, d.dependentsCount)), 1, 11),
    children8to20Count: Math.max(0, Math.trunc(toNum(obj.children8to20Count, d.children8to20Count))),
    taxWithholdingPercent: clamp(
      Math.trunc(toNum(obj.taxWithholdingPercent, d.taxWithholdingPercent)),
      80,
      120,
    ),
    taxCalibrationFactor: clamp(toNum(obj.taxCalibrationFactor, d.taxCalibrationFactor), 0.5, 1.5),
    useAutoInsurance: defaultAutoIns,
    healthInsuranceBase: healthBase,
    healthInsuranceLongTerm: Math.max(
      0,
      Math.round(toNum(obj.healthInsuranceLongTerm, d.healthInsuranceLongTerm)),
    ),
    nationalPension: pension,
    unionFee: Math.max(0, Math.round(toNum(obj.unionFee, d.unionFee))),
    employmentInsuranceRate: clamp(
      toNum(obj.employmentInsuranceRate, d.employmentInsuranceRate),
      0,
      0.1,
    ),
    incomeTaxRate: clamp(toNum(obj.incomeTaxRate, d.incomeTaxRate), 0, 0.5),
  };
}

export function parseRecordsArray(arr: unknown): WorkRecord[] {
  if (!Array.isArray(arr)) return [];
  const records: WorkRecord[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const recStart = Math.round(
      toNum(o.recognizedStartEpochMillis, toNum(o.startEpochMillis, 0)),
    );
    const rawStart = Math.round(toNum(o.rawStartEpochMillis, recStart));
    const endEpochMillis = Math.round(toNum(o.endEpochMillis, 0));
    if (recStart <= 0 || endEpochMillis <= 0) continue;
    records.push({
      id: typeof o.id === 'string' && o.id ? o.id : generateId(),
      rawStartEpochMillis: rawStart,
      recognizedStartEpochMillis: recStart,
      endEpochMillis,
      isHoliday: toBool(o.isHoliday, false),
      breakMinutes: Math.max(0, Math.trunc(toNum(o.breakMinutes, 60))),
      scheduledBreakMinutes: o.scheduledBreakMinutes == null
        ? undefined
        : Math.max(0, Math.trunc(toNum(o.scheduledBreakMinutes, toNum(o.breakMinutes, 60)))),
      ...(o.leaveType === 'annual' || o.leaveType === 'half_am' || o.leaveType === 'half_pm'
        ? { leaveType: o.leaveType }
        : {}),
      memo: typeof o.memo === 'string' ? o.memo : '',
    });
  }
  return records.sort((a, b) => b.recognizedStartEpochMillis - a.recognizedStartEpochMillis);
}

export function parseAdjustmentsArray(arr: unknown): PeriodAdjustment[] {
  if (!Array.isArray(arr)) return [];
  const list: PeriodAdjustment[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const periodKey = typeof o.periodKey === 'string' ? o.periodKey : '';
    if (!periodKey) continue;
    list.push({
      id: typeof o.id === 'string' && o.id ? o.id : generateId(),
      periodKey,
      label: typeof o.label === 'string' && o.label ? o.label : '기타 항목',
      amount: Math.round(toNum(o.amount, 0)),
      isTaxable: toBool(o.isTaxable, true),
    });
  }
  return list;
}

export function parseActiveSession(obj: unknown): ActiveSession | null {
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  const recStart = Math.round(toNum(o.recognizedStartEpochMillis, 0));
  if (recStart <= 0) return null;
  const rawStart = Math.round(toNum(o.rawStartEpochMillis, recStart));
  return {
    rawStartEpochMillis: rawStart,
    recognizedStartEpochMillis: recStart,
    isHoliday: toBool(o.isHoliday, false),
  };
}

// 백업은 이전 버전에서 버전 정보가 없거나, 1/2로 명시했을 수 있다.
function isSupportedBackupVersion(version: unknown): boolean {
  return version === undefined || version === 1 || version === 2;
}

function backupEpochMillis(value: unknown): number | null {
  // 이전 내보내기의 숫자 문자열은 허용하되 boolean/null 등은 숫자로 강제 변환하지 않는다.
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' &&
    Number.isSafeInteger(n) &&
    n > 0 &&
    n <= 8_640_000_000_000_000
    ? n
    : null;
}

function hasValidBackupShiftTimes(value: unknown, isActive: boolean): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const shift = value as Record<string, unknown>;
  const recognized = backupEpochMillis(
    shift.recognizedStartEpochMillis !== undefined || isActive
      ? shift.recognizedStartEpochMillis
      : shift.startEpochMillis,
  );
  if (recognized === null) return false;
  if (shift.rawStartEpochMillis !== undefined && backupEpochMillis(shift.rawStartEpochMillis) === null) {
    return false;
  }
  if (isActive) return true;
  const end = backupEpochMillis(shift.endEpochMillis);
  // rawStart is capture metadata; a manual correction can move the recognized work interval.
  if (end === null) return false;
  if (end > recognized) return true;
  // A completed clock-out can round before recognized clock-in. Keep the earlier stamped time
  // for modern, minute-aligned attendance rows, but continue rejecting legacy reversed rows.
  return shift.recognizedStartEpochMillis !== undefined
    && backupEpochMillis(shift.rawStartEpochMillis) !== null
    && end % 60_000 === 0 && recognized - end <= 86_400_000;
}

/**
 * v1.3.0 JSON 백업 파일 또는 Android 브리지 스냅샷 파싱
 */
export function parseStateJson(
  jsonText: string,
  { validateBackup = false } = {},
): AppStateSnapshot | null {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !parsed.settings) return null;
    if (validateBackup && !isSupportedBackupVersion(parsed.schemaVersion)) return null;
    const settings = parsed.settings as Record<string, unknown>;
    const records = parseRecordsArray(parsed.records);
    const adjustments = parseAdjustmentsArray(parsed.adjustments);
    const activeSession = parseActiveSession(parsed.activeSession);
    if (validateBackup) {
      const hasSalarySettings =
        typeof settings === 'object' &&
        !Array.isArray(settings) &&
        Object.entries(createDefaultSalarySettings()).some(
          ([key, value]) => typeof settings[key] === typeof value,
        );
      const hasUniqueRecordIds = new Set(records.map((record) => record.id)).size === records.length;
      if (
        !hasSalarySettings ||
        !Array.isArray(parsed.records) ||
        records.length !== parsed.records.length ||
        !hasUniqueRecordIds ||
        !parsed.records.every((record) => hasValidBackupShiftTimes(record, false)) ||
        (parsed.adjustments !== undefined &&
          (!Array.isArray(parsed.adjustments) || adjustments.length !== parsed.adjustments.length)) ||
        (parsed.activeSession != null &&
          (!activeSession || !hasValidBackupShiftTimes(parsed.activeSession, true)))
      ) {
        return null;
      }
    }
    return {
      schemaVersion: 2,
      updatedAtMillis: Math.round(
        toNum(parsed.updatedAtMillis, toNum(parsed.exportedAtMillis, Date.now())),
      ),
      settings: parseSettingsObject(settings),
      records,
      adjustments,
      activeSession,
    };
  } catch {
    return null;
  }
}

/**
 * v1.3.0 호환 JSON 백업 문자열 생성 (activeSession 포함)
 */
export function serializeStateJson(state: AppStateSnapshot, pretty = false): string {
  const payload = {
    schemaVersion: 2,
    exportedAtMillis: Date.now(),
    updatedAtMillis: state.updatedAtMillis,
    settings: state.settings,
    records: state.records,
    adjustments: state.adjustments,
    activeSession: state.activeSession,
  };
  return JSON.stringify(payload, null, pretty ? 2 : undefined);
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readLocalStorageState(): AppStateSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return parseStateJson(raw);
  } catch {
    return null;
  }
}

function writeLocalStorageState(state: AppStateSnapshot): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, serializeStateJson(state, false));
  } catch {
    // storage quota ignored safely
  }
}

/**
 * 초기 상태 로드: Android 브리지(SharedPreferences) 우선 동기화, 일반 브라우저는 localStorage
 */
let lastPersistedUpdatedAt = 0;

export function loadInitialState(): AppStateSnapshot {
  const local = readLocalStorageState();
  if (isAndroidBridgeAvailable()) {
    try {
      const nativeRaw = window.SalaryNativeBridge!.getState();
      const nativeState = parseStateJson(nativeRaw);
      if (nativeState) {
        // 기존 v1.3.0 데이터 승계 또는 네이티브 위젯 최신 상태 우선
        const nativeHasData =
          nativeState.settings.isConfigured ||
          nativeState.records.length > 0 ||
          nativeState.activeSession !== null ||
          nativeState.updatedAtMillis > 0;

        if (nativeHasData && (!local || nativeState.updatedAtMillis >= local.updatedAtMillis)) {
          lastPersistedUpdatedAt = Math.max(lastPersistedUpdatedAt, nativeState.updatedAtMillis);
          writeLocalStorageState(nativeState);
          return nativeState;
        }
        if (local && local.updatedAtMillis > nativeState.updatedAtMillis) {
          lastPersistedUpdatedAt = Math.max(lastPersistedUpdatedAt, local.updatedAtMillis);
          window.SalaryNativeBridge!.syncState(serializeStateJson(local, false));
          return local;
        }
        lastPersistedUpdatedAt = Math.max(lastPersistedUpdatedAt, nativeState.updatedAtMillis);
        return nativeState;
      }
    } catch {
      // fallback to localStorage
    }
  }
  const fallback = local ?? createInitialAppState();
  lastPersistedUpdatedAt = Math.max(lastPersistedUpdatedAt, fallback.updatedAtMillis);
  return fallback;
}

/**
 * 상태 영속화: localStorage 저장 + Android 브리지(SharedPreferences + 홈 위젯 즉시 갱신)
 */
export function persistState(state: AppStateSnapshot): AppStateSnapshot {
  const nextUpdatedAt = Math.max(
    Date.now(),
    (state.updatedAtMillis || 0) + 1,
    lastPersistedUpdatedAt + 1,
  );
  lastPersistedUpdatedAt = nextUpdatedAt;
  const stamped: AppStateSnapshot = {
    ...state,
    schemaVersion: 2,
    updatedAtMillis: nextUpdatedAt,
  };
  writeLocalStorageState(stamped);

  if (isAndroidBridgeAvailable()) {
    try {
      const ok = window.SalaryNativeBridge!.syncState(serializeStateJson(stamped, false));
      if (ok === false) {
        const nativeRaw = window.SalaryNativeBridge!.getState();
        const nativeState = parseStateJson(nativeRaw);
        if (nativeState && nativeState.updatedAtMillis >= stamped.updatedAtMillis) {
          lastPersistedUpdatedAt = Math.max(lastPersistedUpdatedAt, nativeState.updatedAtMillis);
          writeLocalStorageState(nativeState);
          return nativeState;
        }
      }
    } catch {
      // ignore bridge error
    }
  }
  return stamped;
}

/**
 * Android 위젯 토글 등 네이티브 변경 수신 구독
 */
export function subscribeNativeStateUpdates(
  onUpdate: (nextState: AppStateSnapshot) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const handler = (json: string) => {
    const parsed = parseStateJson(json);
    if (!parsed) return;
    const local = readLocalStorageState();
    const minAccepted = Math.max(local?.updatedAtMillis ?? 0, lastPersistedUpdatedAt);
    if (parsed.updatedAtMillis < minAccepted) {
      return;
    }
    lastPersistedUpdatedAt = Math.max(lastPersistedUpdatedAt, parsed.updatedAtMillis);
    writeLocalStorageState(parsed);
    onUpdate(parsed);
  };

  window.__onNativeStateUpdated = handler;
  return () => {
    if (window.__onNativeStateUpdated === handler) {
      delete window.__onNativeStateUpdated;
    }
  };
}

export function isLocationBridgeSupported(): boolean {
  return (
    isAndroidBridgeAvailable() &&
    typeof window.SalaryNativeBridge?.getLocationConfig === 'function'
  );
}

export function parseLocationBridgeStatus(json: string): LocationBridgeStatus | null {
  try {
    const o = JSON.parse(json) as Record<string, unknown>;
    if (!o || typeof o !== 'object') return null;
    const mode = o.mode === 'PROMPT_BOTH' ? 'PROMPT_BOTH' : 'AUTO_IN_PROMPT_OUT';
    const lat = toNum(o.latitude, 0);
    const lng = toNum(o.longitude, 0);
    return {
      enabled: toBool(o.enabled, false),
      mode,
      latitude: lat,
      longitude: lng,
      hasWorkplace: toBool(o.hasWorkplace, lat !== 0 || lng !== 0),
      radiusMeters: clamp(Math.trunc(toNum(o.radiusMeters, 200)), 50, 1000),
      clockInUnitMinutes: clamp(Math.trunc(toNum(o.clockInUnitMinutes, 30)), 5, 60),
      clockOutUnitMinutes: clamp(Math.trunc(toNum(o.clockOutUnitMinutes, 15)), 5, 60),
      notifyOnAutoClockIn: toBool(o.notifyOnAutoClockIn, true),
      notifyOnExit: toBool(o.notifyOnExit, true),
      skipLunchExit: toBool(o.skipLunchExit, true),
      skipWeekendAndHoliday: toBool(o.skipWeekendAndHoliday, true),
      suppressedAutoClockInDate:
        typeof o.suppressedAutoClockInDate === 'string' && o.suppressedAutoClockInDate
          ? o.suppressedAutoClockInDate
          : undefined,
      ongoingWorkNotification: toBool(o.ongoingWorkNotification, false),
      fineGranted: toBool(o.fineGranted, false),
      backgroundGranted: toBool(o.backgroundGranted, false),
      notificationGranted: toBool(o.notificationGranted, false),
      batteryOptimizationIgnored:
        typeof o.batteryOptimizationIgnored === 'boolean'
          ? o.batteryOptimizationIgnored
          : undefined,
      message: typeof o.message === 'string' && o.message ? o.message : undefined,
      workplaceCheckMessage:
        typeof o.workplaceCheckMessage === 'string' ? o.workplaceCheckMessage : undefined,
      geofenceRegistrationAt:
        typeof o.geofenceRegistrationAt === 'number' ? o.geofenceRegistrationAt : undefined,
      geofenceRegistrationMessage:
        typeof o.geofenceRegistrationMessage === 'string' ? o.geofenceRegistrationMessage : undefined,
      geofenceTransitionAt: toNum(o.geofenceTransitionAt, 0),
      geofenceTransition:
        o.geofenceTransition === 'enter' || o.geofenceTransition === 'exit'
          ? o.geofenceTransition
          : undefined,
      geofenceErrorAt: toNum(o.geofenceErrorAt, 0),
      geofenceErrorCode: toNum(o.geofenceErrorCode, 0),
    };
  } catch {
    return null;
  }
}

export function loadLocationStatus(): LocationBridgeStatus | null {
  if (!isLocationBridgeSupported()) return null;
  try {
    const raw = window.SalaryNativeBridge!.getLocationConfig!();
    return parseLocationBridgeStatus(raw);
  } catch {
    return null;
  }
}

export function saveLocationConfigToBridge(
  partial: Partial<
    Pick<
      LocationBridgeStatus,
      | 'enabled'
      | 'mode'
      | 'latitude'
      | 'longitude'
      | 'radiusMeters'
      | 'clockInUnitMinutes'
      | 'clockOutUnitMinutes'
      | 'notifyOnAutoClockIn'
      | 'notifyOnExit'
      | 'skipLunchExit'
      | 'skipWeekendAndHoliday'
      | 'ongoingWorkNotification'
    >
  >,
): boolean {
  if (!isLocationBridgeSupported() || !window.SalaryNativeBridge?.saveLocationConfig) return false;
  try {
    return window.SalaryNativeBridge.saveLocationConfig(JSON.stringify(partial));
  } catch {
    return false;
  }
}

export function subscribeLocationStatusUpdates(
  onUpdate: (status: LocationBridgeStatus) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const handler = (json: string) => {
    const parsed = parseLocationBridgeStatus(json);
    if (parsed) onUpdate(parsed);
  };

  window.__onLocationStatusUpdated = handler;
  return () => {
    if (window.__onLocationStatusUpdated === handler) {
      delete window.__onLocationStatusUpdated;
    }
  };
}


export function suppressAutoClockInForDate(isoDate: string): boolean {
  if (!isAndroidBridgeAvailable() || !window.SalaryNativeBridge?.suppressAutoClockInForDate) {
    return false;
  }
  try {
    return window.SalaryNativeBridge.suppressAutoClockInForDate(isoDate);
  } catch {
    return false;
  }
}
