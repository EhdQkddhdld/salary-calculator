import { describe, expect, it } from 'vitest';
import type { WorkRecord } from '../domain/models';
import { findWorkRecordConflict } from '../domain/workRecordValidation';

const work = (id: string, start: number, end: number): WorkRecord => ({
  id,
  rawStartEpochMillis: start,
  recognizedStartEpochMillis: start,
  endEpochMillis: end,
  isHoliday: false,
  breakMinutes: 0,
  memo: '',
});

describe('manual work record conflicts', () => {
  it('rejects exact duplicate endpoints, including empty and reversed records', () => {
    for (const [start, end] of [[1, 5], [1, 1], [5, 1]]) {
      expect(findWorkRecordConflict(work('new', start, end), [work('existing', start, end)]))
        .toBe('duplicate');
    }
    expect(findWorkRecordConflict(work('new', 2, 3), [work('overlap', 1, 4), work('exact', 2, 3)]))
      .toBe('duplicate');
  });

  it('rejects partial, contained, and containing overlaps without blocking adjacent shifts', () => {
    const records = [work('existing', 2, 6)];
    for (const [start, end] of [[1, 3], [3, 4], [1, 7], [5, 7]]) {
      expect(findWorkRecordConflict(work('new', start, end), records)).toBe('overlap');
    }
    for (const [start, end] of [[1, 2], [6, 7], [3, 3], [5, 2]]) {
      expect(findWorkRecordConflict(work('new', start, end), records)).toBeNull();
    }
    expect(findWorkRecordConflict(work('new', 2, 6), [work('reversed', 5, 4), work('empty', 3, 3)]))
      .toBeNull();
  });

  it('allows non-time edits on legacy conflicts without allowing changed endpoints to conflict', () => {
    const editing = work('editing', 2, 6);
    const records = [editing, work('existing', 2, 6), work('overlap', 5, 7)];
    const memoEdit = { ...editing, memo: 'fixed' };
    expect(findWorkRecordConflict(memoEdit, records, editing.id)).toBeNull();
    expect(findWorkRecordConflict(work(editing.id, 4, 8), records, editing.id)).toBe('overlap');
    expect(findWorkRecordConflict(work(editing.id, 5, 7), records, editing.id)).toBe('duplicate');
    expect(findWorkRecordConflict(work(editing.id, 7, 9), records, editing.id)).toBeNull();
    expect(findWorkRecordConflict(work(editing.id, 2, 4), [editing], editing.id)).toBeNull();
  });
});
