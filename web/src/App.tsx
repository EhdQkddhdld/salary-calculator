import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HistoryView } from './components/HistoryView';
import { HomeView, type ClockOutPromptRequest } from './components/HomeView';
import { SettingsView } from './components/SettingsView';
import { WizardView } from './components/WizardView';
import { TodaySlipCard } from './components/TodaySlipCard';
import { closeTopOverlay, installBrowserBackGuard, useBackOverlay, type BackDecision } from './components/backNavigation';
import { formatTime } from './domain/formatters';
import { createPaySnapshot, projectActiveRecord } from './domain/paySnapshot';
import { findWorkRecordConflict, workRecordConflictMessage } from './domain/workRecordValidation';
import { PATCH_HISTORY, WEB_VERSION } from './domain/patchNotes';
import {
  addDays,
  calculatePeriodSummary,
  getBillingPeriod,
  localDateTimeToMillis,
  snapClockInMillis,
  snapClockOutMillis,
  todayLocalDateStr,
} from './domain/calculator';
import {
  type AppStateSnapshot,
  type PeriodAdjustment,
  type SalarySettings,
  type WorkRecord,
  getFixedBaseTotal,
} from './domain/models';
import {
  WIZARD_DRAFT_KEY,
  createInitialAppState,
  generateId,
  isAndroidBridgeAvailable,
  loadInitialState,
  persistState,
  saveLocationConfigToBridge,
  subscribeNativeStateUpdates,
  suppressAutoClockInForDate,
} from './storage/stateStore';

type NavTab = 'home' | 'history' | 'wizard' | 'settings';

const NAV_TABS = [
  ['home', '홈'],
  ['history', '기록'],
  ['wizard', '급여산출기'],
  ['settings', '설정'],
] as const satisfies readonly (readonly [NavTab, string])[];
const RIGHT_TABS = NAV_TABS.filter(([key]) => key !== 'home') as readonly (readonly [Exclude<NavTab, 'home'>, string])[];
const WIDE_QUERY = '(min-width: 700px)';

function useIsWide(): boolean {
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(WIDE_QUERY);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}

const PATCH_NOTE_ID = WEB_VERSION;
const PATCH_SEEN_KEY = 'salarycalc.patchNotesSeen';
const AFTER_TAX_KEY = 'salarycalc.wizardShowAfterTax';

export function App() {
  const [state, setState] = useState<AppStateSnapshot>(() => loadInitialState());
  const currentState = useRef(state);
  const applyState = useCallback((next: AppStateSnapshot) => {
    currentState.current = next;
    setState(next);
  }, []);
  const [tab, setActiveTab] = useState<NavTab>('home');
  const lastBackAt = useRef<number | null>(null);
  const setTab = useCallback((next: NavTab) => {
    lastBackAt.current = null;
    setActiveTab(next);
  }, []);
  const [nowMillis, setNowMillis] = useState(Date.now);
  const isWide = useIsWide();
  // "오늘 명세서" shows after clock-out until the user goes back to 홈 (reset on each clock-out).
  const [slipHidden, setSlipHidden] = useState(false);
  // On the inner screen 홈 is always visible, so pay keeps ticking for every tab.
  const tracksPay = isWide || tab === 'home' || tab === 'history';
  const isWorking = state.activeSession !== null;
  useEffect(() => {
    if (!tracksPay) return;
    const tick = () => setNowMillis(Date.now());
    let id: number | null = null;
    const start = () => {
      if (id !== null) return;
      tick();
      id = window.setInterval(tick, isWorking ? 1000 : 15_000);
    };
    const stop = () => {
      if (id === null) return;
      window.clearInterval(id);
      id = null;
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') stop();
      else start();
    };
    handleVisibility();
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      stop();
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [tracksPay, isWorking]);
  const pay = useMemo(() => tracksPay
    ? createPaySnapshot(state.records, state.activeSession, state.settings, state.adjustments, nowMillis)
    : null, [tracksPay, state, nowMillis]);
  const [showAfterTax, setShowAfterTax] = useState(() => {
    try {
      const nativeChoice = window.SalaryNativeBridge?.getPayDisplayAfterTax?.();
      if (nativeChoice === 'true' || nativeChoice === 'false') return nativeChoice === 'true';
    } catch {
      // Older and unavailable bridges use the per-origin browser preference.
    }
    try {
      return window.localStorage.getItem(AFTER_TAX_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState<string | null>(null);
  const [clockOutRequest, setClockOutRequest] = useState<ClockOutPromptRequest | null>(null);
  const [showPatchNotes, setShowPatchNotes] = useState(false);
  const clearClockOutRequest = useCallback(() => setClockOutRequest(null), []);

  const settings = state.settings;
  const displayedPay = useMemo(() => {
    if (!showAfterTax) {
      return { monthly: getFixedBaseTotal(settings), hourly: settings.hourlyWage };
    }
    const period = getBillingPeriod(todayLocalDateStr(), settings.periodStartDay);
    const summary = calculatePeriodSummary([], period, settings);
    const safeNet = Math.max(0, summary.netPay);
    const ratio = summary.grossPay > 0 ? safeNet / summary.grossPay : 1;
    return {
      monthly: safeNet,
      hourly: Math.round(settings.hourlyWage * ratio * 100) / 100,
    };
  }, [settings, showAfterTax]);
  const displayedHourlyWage = `${displayedPay.hourly.toLocaleString('ko-KR', {
    minimumFractionDigits: Number.isInteger(displayedPay.hourly) ? 0 : 2,
    maximumFractionDigits: 2,
  })}원`;

  const handleShowAfterTaxChange = useCallback((next: boolean) => {
    setShowAfterTax(next);
    try {
      window.SalaryNativeBridge?.setPayDisplayAfterTax?.(next);
    } catch {
      // The browser preference remains usable if the native bridge is unavailable.
    }
    try {
      window.localStorage.setItem(AFTER_TAX_KEY, String(next));
    } catch {
      // Keep the current-session preference if local storage is unavailable.
    }
  }, []);

  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((msg: string) => {
    window.clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const decideBack = useRef<() => BackDecision>(() => 'handled');
  useEffect(() => {
    const handleBack = () => decideBack.current();
    window.salaryHandleBack = handleBack;
    const uninstall = isAndroidBridgeAvailable()
      ? () => undefined
      : installBrowserBackGuard(handleBack, () => showToast('브라우저에서 탭을 닫아 주세요.'));
    return () => {
      uninstall();
      if (window.salaryHandleBack === handleBack) delete window.salaryHandleBack;
    };
  }, [showToast]);

  const commit = useCallback((updater: (prev: AppStateSnapshot) => AppStateSnapshot): boolean => {
    // Serialize successive UI actions against the latest committed snapshot, including before React paints.
    const prev = currentState.current;
    const next = updater(prev);
    if (next === prev) return false;
    applyState(persistState(next));
    return true;
  }, [applyState]);

  useEffect(() => subscribeNativeStateUpdates(applyState), [applyState]);

  useEffect(() => {
    const color = state.settings.accentColor && /^#[0-9a-fA-F]{6}$/.test(state.settings.accentColor)
      ? state.settings.accentColor
      : '#34d399';
    document.documentElement.style.setProperty('--accent', color);
  }, [state.settings.accentColor]);

  useEffect(() => {
    const secColor = state.settings.secondaryTextColor && /^#[0-9a-fA-F]{6}$/.test(state.settings.secondaryTextColor)
      ? state.settings.secondaryTextColor
      : '#a3a9b5';
    document.documentElement.style.setProperty('--text2', secColor);
  }, [state.settings.secondaryTextColor]);

  const pendingClockOutRef = useRef<ClockOutPromptRequest | null>(null);
  useEffect(() => {
    const handler = (sessionStartMillis?: number, referenceMillis?: number) => {
      const request: ClockOutPromptRequest = {
        sessionStartMillis,
        referenceMillis,
        geofenceExitMillis: Number.isFinite(sessionStartMillis) && Number.isFinite(referenceMillis) ? referenceMillis : undefined,
      };
      if (!currentState.current.activeSession && Number.isFinite(sessionStartMillis)) {
        pendingClockOutRef.current = request;
        return;
      }
      pendingClockOutRef.current = null;
      setTab('home');
      setClockOutRequest(request);
    };
    window.__openManualClockOutPrompt = handler;
    return () => {
      if (window.__openManualClockOutPrompt === handler) {
        delete window.__openManualClockOutPrompt;
      }
    };
  }, [setTab]);

  useEffect(() => {
    const pending = pendingClockOutRef.current;
    if (!pending || !state.activeSession) return;
    if (pending.sessionStartMillis === undefined || state.activeSession.rawStartEpochMillis === pending.sessionStartMillis) {
      pendingClockOutRef.current = null;
      setTab('home');
      setClockOutRequest(pending);
    }
  }, [state.activeSession, setTab]);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(PATCH_SEEN_KEY) !== PATCH_NOTE_ID) {
        setShowPatchNotes(true);
      }
    } catch {
      setShowPatchNotes(true);
    }
  }, []);

  const dismissPatchNotes = useCallback(() => {
    try {
      window.localStorage.setItem(PATCH_SEEN_KEY, PATCH_NOTE_ID);
    } catch {
      // 저장이 안 되면 다음 실행에 다시 보여 준다.
    }
    setShowPatchNotes(false);
  }, []);
  const patchOverlay = useBackOverlay(dismissPatchNotes);

  const handleClockIn = (isHoliday: boolean) => {
    const now = Date.now();
    const started = commit((prev) => {
      if (prev.activeSession) return prev;
      const recognized = snapClockInMillis(now, isHoliday, prev.settings);
      return {
        ...prev,
        activeSession: {
          rawStartEpochMillis: now,
          recognizedStartEpochMillis: recognized,
          isHoliday,
        },
      };
    });
    if (started) showToast('출근 기록을 시작했습니다.');
  };

  const handleClockInWithPreset = (
    hour: number,
    minute: number,
    isHoliday: boolean,
    dayOffset = 0,
  ) => {
    const wasActive = currentState.current.activeSession !== null;
    const now = Date.now();
    const targetDate = addDays(todayLocalDateStr(now), dayOffset);
    const recognized = localDateTimeToMillis(targetDate, hour, minute);
    commit((prev) => {
      if (prev.activeSession) {
        return {
          ...prev,
          activeSession: {
            ...prev.activeSession,
            recognizedStartEpochMillis: recognized,
          },
        };
      }
      return {
        ...prev,
        activeSession: {
          rawStartEpochMillis: now,
          recognizedStartEpochMillis: recognized,
          isHoliday,
        },
      };
    });
    const label = `${dayOffset < 0 ? '어제 ' : ''}${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    showToast(
      wasActive
        ? `출근 시각을 ${label}로 변경했습니다.`
        : `${label}에 출근했습니다.`,
    );
  };

  const handleClockOut = (customEndMillis?: number): boolean => {
    const rawNow = Date.now();
    const targetEnd = customEndMillis ?? rawNow;
    const latest = currentState.current;
    const requestedSession = latest.activeSession;
    if (!requestedSession) return false;
    if (!Number.isFinite(targetEnd) || targetEnd > rawNow) {
      showToast('퇴근 시각은 현재 시각 이내로 선택해 주세요.');
      return false;
    }
    const roundedEnd = snapClockOutMillis(targetEnd, latest.settings.clockOutUnitMinutes);
    if (roundedEnd <= 0 || requestedSession.recognizedStartEpochMillis - roundedEnd > 86_400_000) {
      showToast('퇴근 시각이 출근 시각과 너무 멀어요.');
      return false;
    }
    let conflictMsg: string | null = null;
    const saved = commit((prev) => {
      if (
        prev.activeSession?.rawStartEpochMillis !== requestedSession.rawStartEpochMillis ||
        prev.activeSession.recognizedStartEpochMillis !== requestedSession.recognizedStartEpochMillis
      ) return prev;
      const newRecord: WorkRecord = {...projectActiveRecord(prev.activeSession, roundedEnd, prev.settings), id: generateId()};
      const conflict = findWorkRecordConflict(newRecord, prev.records);
      if (conflict) {
        conflictMsg = workRecordConflictMessage(conflict);
        return prev;
      }
      return {
        ...prev,
        records: [newRecord, ...prev.records].sort(
          (a, b) => b.recognizedStartEpochMillis - a.recognizedStartEpochMillis,
        ),
        activeSession: null,
      };
    });
    if (!saved) {
      showToast(conflictMsg ?? '근무 상태가 바뀌었어요. 다시 확인해 주세요.');
      return false;
    }
    suppressAutoClockInForDate(todayLocalDateStr(roundedEnd));
    setSlipHidden(false);
    setTab('home');
    const hhmm = formatTime(roundedEnd);
    if (roundedEnd < requestedSession.recognizedStartEpochMillis) {
      showToast(`출근 시각(${formatTime(requestedSession.recognizedStartEpochMillis)})보다 빨라요. 0시간으로 기록했어요.`);
    } else {
      showToast(`${hhmm} 퇴근 완료! 근무 기록이 저장되었습니다.`);
    }
    return true;
  };

  const handleGeofenceClockOut = (
    sessionStartMillis: number,
    exitMillis: number,
    selectedEndMillis: number,
  ): 'saved' | 'stale' | 'invalid' => {
    const active = currentState.current.activeSession;
    if (!active || active.rawStartEpochMillis !== sessionStartMillis) {
      showToast('이미 종료됐거나 다른 근무의 퇴근 알림이에요.');
      return 'stale';
    }
    const bridge = window.SalaryNativeBridge;
    if (!bridge?.confirmGeofenceClockOut) {
      showToast('앱을 업데이트하거나 홈의 퇴근 버튼으로 직접 기록해 주세요.');
      return 'stale';
    }
    let status: string;
    try {
      status = bridge.confirmGeofenceClockOut(sessionStartMillis, exitMillis, selectedEndMillis, active.recognizedStartEpochMillis);
    } catch {
      showToast('퇴근을 저장하지 못했어요. 다시 시도해 주세요.');
      return 'invalid';
    }
    if (status === 'saved' || status === 'stale') {
      // Native performed the transaction (or rejected a stale action). Read only, do not sync over it.
      try {
        window.__onNativeStateUpdated?.(bridge.getState());
      } catch {
        // The native state notification can still refresh the WebView.
      }
    }
    if (status === 'saved') {
      setSlipHidden(false);
      setTab('home');
      const rounded = snapClockOutMillis(selectedEndMillis, currentState.current.settings.clockOutUnitMinutes);
      if (rounded < active.recognizedStartEpochMillis) {
        showToast(`출근 시각(${formatTime(active.recognizedStartEpochMillis)})보다 빨라요. 0시간으로 기록했어요.`);
      } else {
        showToast(`${formatTime(rounded)} 퇴근 완료! 근무 기록이 저장되었습니다.`);
      }
      return 'saved';
    }
    if (status === 'stale') {
      showToast('지난 퇴근 알림이에요. 필요하면 홈에서 퇴근해 주세요.');
      return 'stale';
    }
    showToast('퇴근 시각을 확인하고 다시 선택해 주세요.');
    return 'invalid';
  };

  const handleCancelActiveSession = () => {
    const activeStart = currentState.current.activeSession?.rawStartEpochMillis;
    commit((prev) => ({
      ...prev,
      activeSession: null,
    }));
    suppressAutoClockInForDate(todayLocalDateStr(activeStart));
    showToast('출근 상태를 취소했습니다.');
  };

  const handleToggleActiveHoliday = (isHoliday: boolean) => {
    commit((prev) => {
      if (!prev.activeSession) return prev;
      return {
        ...prev,
        activeSession: {
          ...prev.activeSession,
          isHoliday,
        },
      };
    });
  };

  const saveManualRecord = (record: WorkRecord, editing: boolean): boolean => {
    let refusal: string | null = null;
    const saved = commit((prev) => {
      const matches = prev.records.filter((r) => r.id === record.id).length;
      if (matches !== (editing ? 1 : 0)) {
        refusal = '저장할 기록을 하나로 확인할 수 없어요. 기록을 다시 확인해 주세요.';
        return prev;
      }
      const original = editing ? prev.records.find((r) => r.id === record.id) : undefined;
      const timesChanged = !original || original.recognizedStartEpochMillis !== record.recognizedStartEpochMillis
        || original.endEpochMillis !== record.endEpochMillis;
      const activeEndBound = Math.max(Date.now(), prev.activeSession?.recognizedStartEpochMillis ?? 0);
      if (timesChanged && prev.activeSession && record.recognizedStartEpochMillis < record.endEpochMillis
        && prev.activeSession.recognizedStartEpochMillis < record.endEpochMillis
        && record.recognizedStartEpochMillis < activeEndBound) {
        refusal = '진행 중인 근무와 시간이 겹쳐요. 퇴근 후 다시 확인해 주세요.';
        return prev;
      }
      const conflict = findWorkRecordConflict(record, prev.records, editing ? record.id : undefined);
      if (conflict) {
        refusal = workRecordConflictMessage(conflict);
        return prev;
      }
      return {
        ...prev,
        records: (editing
          ? prev.records.map((r) => (r.id === record.id ? record : r))
          : [record, ...prev.records])
          .sort((a, b) => b.recognizedStartEpochMillis - a.recognizedStartEpochMillis),
      };
    });
    if (refusal) showToast(refusal);
    if (saved) showToast(editing ? '근무 기록을 수정했습니다.' : '근무 기록을 추가했습니다.');
    return saved;
  };

  const handleAddRecord = (record: WorkRecord) => saveManualRecord(record, false);
  const handleUpdateRecord = (updated: WorkRecord) => saveManualRecord(updated, true);

  const handleDeleteRecord = (id: string) => {
    const target = currentState.current.records.find((r) => r.id === id);
    const deleted = commit((prev) => {
      if (prev.records.filter((r) => r.id === id).length !== 1) return prev;
      return { ...prev, records: prev.records.filter((r) => r.id !== id) };
    });
    if (deleted && target && todayLocalDateStr(target.recognizedStartEpochMillis) === todayLocalDateStr()) {
      suppressAutoClockInForDate(todayLocalDateStr());
    }
    showToast(deleted ? '근무 기록을 삭제했습니다.' : '삭제할 기록을 하나로 확인할 수 없어요.');
  };

  const handleApplyBreakSchedule = (recordIds: ReadonlySet<string>, breakMinutes: number) => {
    commit((prev) => ({
      ...prev,
      records: prev.records.map((record) => recordIds.has(record.id)
        ? { ...record, breakMinutes, scheduledBreakMinutes: breakMinutes }
        : record),
    }));
    showToast('기존 기록에 현재 휴게 기준을 적용했습니다.');
  };

  const handleAddAdjustment = (adj: PeriodAdjustment) => {
    commit((prev) => ({
      ...prev,
      adjustments: [...prev.adjustments, adj],
    }));
    showToast(`${adj.label} 항목을 반영했습니다.`);
  };

  const handleDeleteAdjustment = (id: string) => {
    commit((prev) => ({
      ...prev,
      adjustments: prev.adjustments.filter((a) => a.id !== id),
    }));
  };

  const handleUpdateSettings = (nextSettings: SalarySettings) => {
    commit((prev) => ({
      ...prev,
      settings: nextSettings,
    }));
  };

  const handleApplyWizardSettings = (nextSettings: SalarySettings) => {
    handleUpdateSettings(nextSettings);
    setTab('home');
    showToast('맞춤 급여 프로필이 저장되었습니다.');
  };

  const handleImportState = (nextState: AppStateSnapshot) => {
    try {
      window.localStorage.removeItem(WIZARD_DRAFT_KEY);
    } catch {
      // ignore storage errors
    }
    commit(() => nextState);
    saveLocationConfigToBridge({
      clockInUnitMinutes: nextState.settings.clockInUnitMinutes,
      clockOutUnitMinutes: nextState.settings.clockOutUnitMinutes,
    });
  };

  const handleResetAll = () => {
    try {
      window.localStorage.removeItem(WIZARD_DRAFT_KEY);
    } catch {
      // ignore storage errors
    }
    const fresh = createInitialAppState();
    commit(() => fresh);
    saveLocationConfigToBridge({
      clockInUnitMinutes: fresh.settings.clockInUnitMinutes,
      clockOutUnitMinutes: fresh.settings.clockOutUnitMinutes,
    });
  };

  const hasClockedOutToday = pay !== null && !state.activeSession && state.records.some((record) =>
    record.endEpochMillis <= pay.nowMillis && todayLocalDateStr(record.endEpochMillis) === pay.today
  );
  // The daily breakdown is assigned to the record's work date, not its checkout date.
  // Keep the completed status but don't open a zero-value slip after an overnight shift.
  const canShowTodaySlip = hasClockedOutToday && Boolean(pay?.daily.hasWork);
  const showSlip = canShowTodaySlip && !slipHidden && tab === 'home';
  useLayoutEffect(() => {
    decideBack.current = () => {
      const isWideSplit = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 700px)').matches;
      if (closeTopOverlay()) {
        lastBackAt.current = null;
      } else if (showSlip) {
        setSlipHidden(true);
        lastBackAt.current = null;
      } else if (tab !== 'home' && !(isWideSplit && tab === 'history')) {
        setTab('home');
        window.scrollTo(0, 0);
        document.querySelectorAll<HTMLElement>('.ds-pane-scroll').forEach((el) => { el.scrollTop = 0; });
      } else {
        const now = performance.now();
        if (lastBackAt.current !== null && now - lastBackAt.current <= 2000) {
          lastBackAt.current = null;
          setToast(null);
          return 'exit';
        }
        lastBackAt.current = now;
        showToast('한 번 더 누르면 종료');
      }
      return 'handled';
    };
  }, [setTab, showSlip, showToast, tab]);

  const handleShareSlip = useCallback(async (text: string) => {
    const title = '오늘 명세서';
    try {
      if (window.SalaryNativeBridge?.shareText?.(text, title)) return;
    } catch {
      // Fall through to the browser share sheet.
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('복사했어요');
    } catch {
      showToast('공유하지 못했어요. 다시 시도해 주세요.');
    }
  }, [showToast]);

  const toastNode = toast && (
    <div role="status" className="fixed left-1/2 top-4 z-[90] w-max max-w-[calc(100%-2rem)] -translate-x-1/2 text-center rounded-2xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-950 shadow-xl">
      {toast}
    </div>
  );

  const patchNotesNode = showPatchNotes && (
    <div ref={showPatchNotes ? patchOverlay : undefined} className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="patch-notes-title"
        className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-2xl bg-[var(--surface)] p-5 ring-1 ring-white/10"
      >
        <p className="text-xs font-semibold text-emerald-300">v2.2.12 이후</p>
        <h2 id="patch-notes-title" className="mt-1 text-xl font-extrabold text-white">패치 내역</h2>
        <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {PATCH_HISTORY.map(({ version, title, items }) => (
            <section key={version} className="rounded-xl bg-[var(--bg)] p-3">
              <h3 className="text-sm font-bold text-slate-100">
                <span className="mr-2 text-emerald-300">v{version}</span>{title}
              </h3>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-200">
                {items.map((note) => <li key={note}>{note}</li>)}
              </ul>
            </section>
          ))}
        </div>
        <button type="button" onClick={dismissPatchNotes} className="ds-btn mt-4">
          확인
        </button>
      </section>
    </div>
  );

  const homeNode = pay && (
    <HomeView
      showAfterTax={showAfterTax}
      onShowAfterTaxChange={handleShowAfterTaxChange}
      settings={state.settings}
      pay={pay}
      hourlyWageLabel={displayedHourlyWage}
      activeSession={state.activeSession}
      hasClockedOutToday={hasClockedOutToday}
      onOpenSlip={canShowTodaySlip ? () => {
        setSlipHidden(false);
        setTab('home');
      } : undefined}
      clockOutRequest={clockOutRequest}
      onClockOutRequestHandled={clearClockOutRequest}
      onClockIn={handleClockIn}
      onClockInWithPreset={handleClockInWithPreset}
      onClockOut={handleClockOut}
      onGeofenceClockOut={handleGeofenceClockOut}
      onCancelActiveSession={handleCancelActiveSession}
      onToggleActiveHoliday={handleToggleActiveHoliday}
      onOpenWizard={() => setTab('wizard')}
    />
  );

  const slipNode = (inPane: boolean) => pay && (
    <TodaySlipCard
      pay={pay}
      inPane={inPane}
      onShare={handleShareSlip}
      onClose={inPane ? undefined : () => setSlipHidden(true)}
    />
  );

  const historyNode = pay && (
    <HistoryView
      showAfterTax={showAfterTax}
      onShowAfterTaxChange={handleShowAfterTaxChange}
      settings={state.settings}
      records={state.records}
      adjustments={state.adjustments}
      pay={pay}
      onAddAdjustment={handleAddAdjustment}
      onDeleteAdjustment={handleDeleteAdjustment}
      onOpenWizard={() => setTab('wizard')}
      onAddRecord={handleAddRecord}
      onUpdateRecord={handleUpdateRecord}
      onDeleteRecord={handleDeleteRecord}
    />
  );

  const wizardNode = (
    <WizardView
      currentSettings={settings}
      showAfterTax={showAfterTax}
      onShowAfterTaxChange={handleShowAfterTaxChange}
      displayedMonthlyPay={displayedPay.monthly}
      displayedHourlyWage={displayedHourlyWage}
      onApplySettings={handleApplyWizardSettings}
    />
  );

  const settingsNode = (
    <SettingsView
      state={state}
      onUpdateSettings={handleUpdateSettings}
      onApplyBreakSchedule={handleApplyBreakSchedule}
      onImportState={handleImportState}
      onResetAll={handleResetAll}
      onOpenPatchNotes={() => setShowPatchNotes(true)}
    />
  );

  if (isWide) {
    // Fold inner screen: left = 홈 (440px), right = 기록 / 급여산출기 / 설정 / 오늘 명세서 (spec 4).
    const rightTab: Exclude<NavTab, 'home'> = tab === 'home' ? 'history' : tab;
    return (
      <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
        {toastNode}
        {patchNotesNode}
        <div className="ds-split">
          <section className="ds-pane" aria-label="홈">
            <main className="ds-pane-scroll">{homeNode}</main>
          </section>
          <div className="ds-divider" aria-hidden="true" />
          <section className="ds-pane ds-pane-right" aria-label={showSlip ? '오늘 명세서' : RIGHT_TABS.find(([key]) => key === rightTab)?.[1]}>
            {showSlip ? (
              <div className="ds-hdr">
                <span className="ds-hdr-title">오늘 명세서</span>
                <button type="button" className="ml-auto" onClick={() => setSlipHidden(true)}>닫기</button>
              </div>
            ) : (
              <nav className="ds-hdr" aria-label="주요 메뉴" role="tablist">
                {RIGHT_TABS.map(([key, label]) => (
                  <button
                    key={key}
                    id={`nav-${key}`}
                    type="button"
                    role="tab"
                    aria-selected={rightTab === key}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            )}
            <div className="ds-pane-scroll">
              {showSlip
                ? slipNode(true)
                : rightTab === 'history'
                  ? historyNode
                  : rightTab === 'wizard'
                    ? wizardNode
                    : settingsNode}
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
        {toastNode}
        {patchNotesNode}

        {/* 본문 (앱 상단 헤더 없음, spec 5-1) */}
        <main className="ds-main flex-1 px-5 pt-5">
          {tab === 'home' && (showSlip ? slipNode(false) : homeNode)}
          {tab === 'history' && historyNode}
          {tab === 'wizard' && wizardNode}
          {tab === 'settings' && settingsNode}
        </main>

        {/* 하단 탭: 글자만, 아이콘 없음 */}
        <nav aria-label="주요 메뉴" className="ds-nav fixed bottom-0 left-0 right-0 z-30 mx-auto max-w-lg">
          {NAV_TABS.map(([key, label]) => (
            <button
              key={key}
              id={`nav-${key}`}
              aria-current={tab === key ? 'page' : undefined}
              type="button"
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}

export default App;
