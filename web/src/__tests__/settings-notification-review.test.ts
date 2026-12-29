import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NotificationHistoryPanel, readAttendanceHistory } from '../components/NotificationHistoryPanel';
import { SettingsView } from '../components/SettingsView';
import { parseNotificationHistory } from '../storage/notificationHistory';
import { createInitialAppState } from '../storage/stateStore';
import { PATCH_HISTORY, WEB_VERSION } from '../domain/patchNotes';

const make = (id: string, t: number, title = '출근 확인') => ({
  id, title, body: '테스트 기록', postedAtEpochMillis: t,
});

afterEach(() => vi.unstubAllGlobals());

describe('attendance notification history', () => {
  it('filters bad entries, deduplicates, and renders newest first', () => {
    const raw = JSON.stringify([make('a', 1000), make('b', 1200), make('a', 5000), null, make('bad', 0), make('blank', 1500, ' ')]);
    expect(parseNotificationHistory(raw)?.map((r) => r.id)).toEqual(['b', 'a']);
    expect(parseNotificationHistory('{')).toBeNull();
    expect(parseNotificationHistory('{}')).toBeNull();
  });

  it('keeps at most 50 recent entries', () => {
    const entries = Array.from({ length: 53 }, (_, i) => make(String(i), i + 1));
    const rows = parseNotificationHistory(JSON.stringify(entries))!;
    expect(rows).toHaveLength(50);
    expect(rows[0].id).toBe('52');
    expect(rows[49].id).toBe('3');
  });

  it('uses the Android bridge and safely displays the notification copy as text', () => {
    const get = vi.fn(() => JSON.stringify([make('a', 1000, '<확인>')]));
    vi.stubGlobal('window', { SalaryNativeBridge: { getNotificationHistory: get, clearNotificationHistory: () => true } });
    const html = renderToStaticMarkup(createElement(NotificationHistoryPanel, { refreshToken: 0 }));
    expect(get).toHaveBeenCalledTimes(1);
    expect(html).toContain('&lt;확인&gt;');
    expect(html).toContain('알림 기록 지우기');
  });

  it('distinguishes unsupported browsers from a valid empty or failed read', () => {
    expect(readAttendanceHistory()).toEqual({ status: 'unsupported' });
    vi.stubGlobal('window', { SalaryNativeBridge: { getNotificationHistory: () => '[]' } });
    expect(readAttendanceHistory()).toEqual({ status: 'ready', items: [] });
    vi.stubGlobal('window', { SalaryNativeBridge: { getNotificationHistory: () => { throw Error('offline'); } } });
    expect(readAttendanceHistory()).toEqual({ status: 'error' });
  });
});

describe('settings and patch history', () => {
  it('separates backup from destructive reset and keeps patch history reachable', () => {
    const html = renderToStaticMarkup(createElement(SettingsView, {
      state: createInitialAppState(), onUpdateSettings: () => {}, onImportState: () => {},
      onResetAll: () => {}, onOpenPatchNotes: () => {}, onApplyBreakSchedule: () => {},
    }));
    expect(html).not.toContain('설정 바로가기');
    const backup = html.indexOf('id="settings-backup"');
    const reset = html.indexOf('id="settings-reset"');
    expect(backup).toBeGreaterThan(0);
    expect(reset).toBeGreaterThan(backup);
    expect(html.indexOf('전체 데이터 0원 초기화')).toBeGreaterThan(reset);
    expect(html).toContain('패치 내역');
  });

  it('shows the Android setup in order without dropping advanced controls', () => {
    vi.stubGlobal('window', { SalaryNativeBridge: {
      getLocationConfig: () => JSON.stringify({ enabled: false, hasWorkplace: false }),
    } });
    const html = renderToStaticMarkup(createElement(SettingsView, {
      state: createInitialAppState(), onUpdateSettings: () => {}, onImportState: () => {},
      onResetAll: () => {}, onOpenPatchNotes: () => {}, onApplyBreakSchedule: () => {},
    }));
    const setup = html.slice(html.indexOf('id="location-settings-panel"'), html.indexOf('id="settings-notifications"'));
    const steps = ['1. 권한 허용', '2. 회사 위치 등록', '3. 동작 방식 선택', '자동 출퇴근 켜기']
      .map((title) => setup.indexOf(title));
    expect(steps.every((step) => step > 0)).toBe(true);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(html).toContain('감지 범위 조정');
    expect(html).toContain('근무 중 상시표시 알림창');
    expect(html).toContain('알림 · 점심시간 세부 설정');
    expect(html).toContain('btn-test-exit-notif');
    expect(html).toContain('decimal-suffix-preview');
  });

  it('offers bulk application in unpaid break settings when saved breaks differ', () => {
    const state = createInitialAppState();
    state.settings.defaultBreakMinutes = 90;
    state.records = [{
      id: 'saved', rawStartEpochMillis: 1000, recognizedStartEpochMillis: 1000,
      endEpochMillis: 2000, isHoliday: false, breakMinutes: 60, memo: '',
    }];
    const html = renderToStaticMarkup(createElement(SettingsView, {
      state, onUpdateSettings: () => {}, onImportState: () => {},
      onResetAll: () => {}, onOpenPatchNotes: () => {}, onApplyBreakSchedule: () => {},
    }));
    const section = html.match(/<section aria-labelledby="unpaid-break-settings-title".*?<\/section>/)?.[0];
    expect(section).toContain('기존 기록에 현재 휴게 기준 일괄 적용');
  });

  it('records every release since v2.2.12 in descending order', () => {
    expect(WEB_VERSION).toBe('2.7.11');
    expect(PATCH_HISTORY.map((v) => v.version)).toEqual([
      '2.7.11', '2.7.10', '2.7.9', '2.7.8', '2.7.7', '2.7.6', '2.7.5', '2.7.4', '2.7.3', '2.7.2', '2.7.1', '2.7.0', '2.6.5', '2.6.4', '2.6.3', '2.6.2', '2.6.1', '2.6.0', '2.5.5', '2.5.4', '2.5.3', '2.5.2', '2.5.1', '2.5.0', '2.4.0', '2.3.4', '2.3.3', '2.3.2', '2.3.1', '2.3.0', '2.2.39', '2.2.38', '2.2.37', '2.2.36', '2.2.35', '2.2.34', '2.2.33', '2.2.32', '2.2.31', '2.2.30', '2.2.29', '2.2.28', '2.2.27', '2.2.26', '2.2.25', '2.2.24', '2.2.23', '2.2.22', '2.2.21', '2.2.20', '2.2.19', '2.2.18', '2.2.17', '2.2.16', '2.2.15', '2.2.14', '2.2.13',
    ]);
  });
});
