import type { WorkRecord } from './models';

type Endpoints = Pick<WorkRecord, 'recognizedStartEpochMillis' | 'endEpochMillis'>;

export type WorkRecordConflict = 'duplicate' | 'overlap';

function hasSameEndpoints(a: Endpoints, b: Endpoints): boolean {
  return a.recognizedStartEpochMillis === b.recognizedStartEpochMillis
    && a.endEpochMillis === b.endEpochMillis;
}

/**
 * Existing records are not sanitized retroactively. A non-time edit to one of
 * those records may be saved, even when the original endpoints conflict.
 * Paying intervals are half-open, with zero-hour and reversed records empty.
 */
export function findWorkRecordConflict(
  proposed: Endpoints,
  records: readonly WorkRecord[],
  editingId?: string,
): WorkRecordConflict | null {
  const original = editingId === undefined ? undefined : records.find((record) => record.id === editingId);
  if (original && hasSameEndpoints(original, proposed)) return null;

  const start = proposed.recognizedStartEpochMillis;
  const end = proposed.endEpochMillis;
  let hasOverlap = false;
  for (const record of records) {
    if (record.id === editingId) continue;
    if (hasSameEndpoints(record, proposed)) return 'duplicate';
    if (
      start < end
      && record.recognizedStartEpochMillis < record.endEpochMillis
      && start < record.endEpochMillis
      && record.recognizedStartEpochMillis < end
    ) {
      hasOverlap = true;
    }
  }

  return hasOverlap ? 'overlap' : null;
}

export function workRecordConflictMessage(conflict: WorkRecordConflict): string {
  return conflict === 'duplicate'
    ? '출근·퇴근 시각이 같은 기록이 이미 있어요.'
    : '기존 근무 기록과 시간이 겹쳐요. 출근·퇴근 시각을 확인해 주세요.';
}
