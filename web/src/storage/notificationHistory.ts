export interface AttendanceNotification {
  id: string;
  title: string;
  body: string;
  postedAtEpochMillis: number;
}

export function parseNotificationHistory(raw: string): AttendanceNotification[] | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return null;
    const seen = new Set<string>();
    return value
      .filter((item): item is AttendanceNotification => {
        if (
          !item || typeof item !== 'object' ||
          typeof item.id !== 'string' || !item.id ||
          typeof item.title !== 'string' || !item.title.trim() ||
          typeof item.body !== 'string' ||
          typeof item.postedAtEpochMillis !== 'number' ||
          !Number.isSafeInteger(item.postedAtEpochMillis) ||
          item.postedAtEpochMillis <= 0 || item.postedAtEpochMillis > 8.64e15 ||
          seen.has(item.id)
        ) return false;
        seen.add(item.id);
        return true;
      })
      .sort((a, b) => b.postedAtEpochMillis - a.postedAtEpochMillis)
      .slice(0, 50)
      .map(({ id, title, body, postedAtEpochMillis }) => ({ id, title, body, postedAtEpochMillis }));
  } catch {
    return null;
  }
}
