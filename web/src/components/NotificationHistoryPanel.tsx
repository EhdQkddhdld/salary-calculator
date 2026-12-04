import { useCallback, useEffect, useState } from 'react';
import { Bell, RefreshCw } from 'lucide-react';
import { parseNotificationHistory, type AttendanceNotification } from '../storage/notificationHistory';
import { ConfirmModal } from './FormControls';

export const notificationDateTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

type HistoryState =
  | { status: 'unsupported' | 'error' }
  | { status: 'ready'; items: AttendanceNotification[] };

export function readAttendanceHistory(): HistoryState {
  const bridge = typeof window === 'undefined' ? undefined : window.SalaryNativeBridge;
  if (typeof bridge?.getNotificationHistory !== 'function') return { status: 'unsupported' };
  try {
    const items = parseNotificationHistory(bridge.getNotificationHistory());
    return items ? { status: 'ready', items } : { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

export function NotificationHistoryPanel({ refreshToken }: { refreshToken: number }) {
  const [state, setState] = useState(readAttendanceHistory);
  const [showAll, setShowAll] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState('');
  const refresh = useCallback(() => setState(readAttendanceHistory()), []);

  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [refresh, refreshToken]);

  if (state.status === 'unsupported') {
    return (
      <p className="rounded-xl bg-slate-950/50 p-3 text-sm leading-relaxed text-slate-300">
        알림 기록은 이 기능을 지원하는 Android 앱에서 볼 수 있어요. 웹에서는 표시되지 않아요.
      </p>
    );
  }

  const items = state.status === 'ready' ? state.items : [];
  const visibleItems = showAll ? items : items.slice(0, 6);
  const canClear = typeof window !== 'undefined'
    && typeof window.SalaryNativeBridge?.clearNotificationHistory === 'function';

  const clear = () => {
    try {
      if (window.SalaryNativeBridge?.clearNotificationHistory?.()) {
        refresh();
        setShowAll(false);
        setFeedback('알림 기록을 지웠어요.');
      } else {
        setFeedback('알림 기록을 지우지 못했어요. 다시 시도해 주세요.');
      }
    } catch {
      setFeedback('알림 기록을 지우지 못했어요. 다시 시도해 주세요.');
    }
    setConfirmClear(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-300">
          {state.status === 'ready' ? `최근 ${items.length}개 · 최대 50개` : '알림 기록'}
        </span>
        <button
          type="button"
          onClick={refresh}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-slate-800 px-3 text-xs font-semibold text-slate-100"
        >
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
          새로고침
        </button>
      </div>
      {feedback && <p role="status" className="text-xs text-slate-200">{feedback}</p>}
      {state.status === 'error' ? (
        <p role="status" className="rounded-xl bg-slate-950/50 p-3 text-sm text-amber-200">
          알림 기록을 불러오지 못했어요. 새로고침해 주세요.
        </p>
      ) : items.length ? (
        <ul className="divide-y divide-slate-700/70 rounded-xl bg-slate-950/50 px-3">
          {visibleItems.map((item) => (
            <li key={item.id} className="flex gap-2.5 py-3">
              <Bell aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="break-words text-sm font-semibold text-slate-100">{item.title}</span>
                  <time dateTime={new Date(item.postedAtEpochMillis).toISOString()} className="text-xs tabular-nums text-slate-300">
                    {notificationDateTime.format(item.postedAtEpochMillis)}
                  </time>
                </div>
                {item.body && <p className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-slate-300">{item.body}</p>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-slate-950/50 p-3 text-sm leading-relaxed text-slate-300">
          아직 기록된 알림이 없어요. 업데이트 후 이 앱이 보낸 출퇴근 알림부터 여기에 표시돼요.
        </p>
      )}
      {items.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2">
          {items.length > 6 && (
            <button type="button" onClick={() => setShowAll(!showAll)} className="min-h-9 rounded-lg bg-slate-800 px-3 text-xs font-bold text-slate-100">
              {showAll ? '6개만 보기' : `전체 ${items.length}개 보기`}
            </button>
          )}
          {canClear && (
            <button type="button" onClick={() => setConfirmClear(true)} className="min-h-9 rounded-lg px-3 text-xs font-semibold text-slate-300 hover:bg-slate-800">
              알림 기록 지우기
            </button>
          )}
        </div>
      )}
      {confirmClear && (
        <ConfirmModal
          title="알림 기록을 지울까요?"
          message="이 목록만 비웁니다. 실제 출퇴근 기록과 급여 설정은 바뀌지 않아요."
          confirmLabel="알림 기록 지우기"
          danger
          onCancel={() => setConfirmClear(false)}
          onConfirm={clear}
        />
      )}
    </div>
  );
}
