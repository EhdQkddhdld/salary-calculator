import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialAppState,
  parseLocationBridgeStatus,
  persistState,
  serializeStateJson,
  subscribeNativeStateUpdates,
  suppressAutoClockInForDate,
  type SalaryNativeBridgeApi,
} from '../storage/stateStore';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

describe('Phase 1 v2.7.8 sync guards & location suppression', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    const storage = createMemoryStorage();
    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      localStorage: storage,
    };
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('guarantees strictly monotonic updatedAtMillis on consecutive persistState calls', () => {
    const base = createInitialAppState();
    const first = persistState(base);
    const second = persistState(first);
    expect(second.updatedAtMillis).toBeGreaterThan(first.updatedAtMillis);
  });

  it('rejects stale native snapshots in subscribeNativeStateUpdates', () => {
    const latest = persistState({
      ...createInitialAppState(),
      updatedAtMillis: 10_000,
    });
    const received: number[] = [];
    const unsubscribe = subscribeNativeStateUpdates((next) => {
      received.push(next.updatedAtMillis);
    });

    const staleJson = serializeStateJson({
      ...createInitialAppState(),
      updatedAtMillis: latest.updatedAtMillis - 5_000,
    });
    (globalThis as { window: { __onNativeStateUpdated?: (j: string) => void } }).window.__onNativeStateUpdated?.(staleJson);
    expect(received).toEqual([]);

    const newerJson = serializeStateJson({
      ...createInitialAppState(),
      updatedAtMillis: latest.updatedAtMillis + 5_000,
    });
    (globalThis as { window: { __onNativeStateUpdated?: (j: string) => void } }).window.__onNativeStateUpdated?.(newerJson);
    expect(received).toEqual([latest.updatedAtMillis + 5_000]);

    unsubscribe();
  });

  it('pulls newer native state when syncState returns false', () => {
    const newerNative = {
      ...createInitialAppState(),
      updatedAtMillis: Date.now() + 60_000,
      activeSession: {
        rawStartEpochMillis: 1_700_000_000_000,
        recognizedStartEpochMillis: 1_700_000_000_000,
        isHoliday: false,
      },
    };
    const bridge: SalaryNativeBridgeApi = {
      getState: vi.fn(() => serializeStateJson(newerNative)),
      syncState: vi.fn(() => false),
      triggerWidgetRefresh: vi.fn(),
    };
    (globalThis as { window: { SalaryNativeBridge?: SalaryNativeBridgeApi } }).window.SalaryNativeBridge = bridge;

    const result = persistState(createInitialAppState());
    expect(bridge.syncState).toHaveBeenCalledTimes(1);
    expect(bridge.getState).toHaveBeenCalledTimes(1);
    expect(result.updatedAtMillis).toBe(newerNative.updatedAtMillis);
    expect(result.activeSession).toEqual(newerNative.activeSession);
  });

  it('parses skipWeekendAndHoliday default ON and suppressedAutoClockInDate', () => {
    const parsed = parseLocationBridgeStatus(JSON.stringify({
      enabled: true,
      mode: 'AUTO_IN_PROMPT_OUT',
      latitude: 37.5,
      longitude: 127.0,
      suppressedAutoClockInDate: '2026-12-25',
    }));
    expect(parsed?.skipWeekendAndHoliday).toBe(true);
    expect(parsed?.suppressedAutoClockInDate).toBe('2026-12-25');
  });

  it('calls native suppressAutoClockInForDate bridge when available', () => {
    const suppressFn = vi.fn(() => true);
    const bridge: SalaryNativeBridgeApi = {
      getState: vi.fn(() => '{}'),
      syncState: vi.fn(() => true),
      triggerWidgetRefresh: vi.fn(),
      suppressAutoClockInForDate: suppressFn,
    };
    (globalThis as { window: { SalaryNativeBridge?: SalaryNativeBridgeApi } }).window.SalaryNativeBridge = bridge;

    expect(suppressAutoClockInForDate('2026-12-25')).toBe(true);
    expect(suppressFn).toHaveBeenCalledWith('2026-12-25');
  });
});
