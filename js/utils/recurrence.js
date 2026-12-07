/**
 * Non-duplicating Schedule Recurrence Engine & Conflict Detector.
 * Generates virtual occurrences on-the-fly from a single master schedule record
 * so IndexedDB and Google Sheets never get polluted with duplicate rows.
 */
import { addDays, timeToMinutes } from './dates.js';

const JS_DAY_TO_CODE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function parseLocalDate(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function daysBetween(startStr, endStr) {
  const a = parseLocalDate(startStr);
  const b = parseLocalDate(endStr);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function getMondayStart(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function isRecurringSchedule(schedule) {
  return Boolean(schedule?.recurrence && schedule.recurrence !== 'none');
}

export function isScheduleCompletedOnDate(schedule, dateStr) {
  if (!schedule) return false;
  if (isRecurringSchedule(schedule)) {
    return Array.isArray(schedule.completedDates) && schedule.completedDates.includes(dateStr);
  }
  return schedule.status === 'Completed';
}

/**
 * Determine whether a master schedule record occurs on targetDateStr (YYYY-MM-DD).
 */
export function scheduleOccursOnDate(schedule, targetDateStr) {
  if (!schedule || !schedule.date || !targetDateStr) return false;
  if (schedule.deleted || schedule.deletedAt) return false;

  const baseDate = schedule.date;
  if (targetDateStr < baseDate) return false;

  const recurrence = String(schedule.recurrence || 'none').toLowerCase();
  if (recurrence === 'none' || !recurrence) {
    return baseDate === targetDateStr;
  }

  if (schedule.recurrenceEndDate && targetDateStr > schedule.recurrenceEndDate) {
    return false;
  }

  if (Array.isArray(schedule.recurrenceExceptions) && schedule.recurrenceExceptions.includes(targetDateStr)) {
    return false;
  }

  const interval = Math.max(1, Number(schedule.recurrenceInterval || 1));
  const targetDt = parseLocalDate(targetDateStr);
  const baseDt = parseLocalDate(baseDate);
  const targetCode = JS_DAY_TO_CODE[targetDt.getDay()];

  if (recurrence === 'daily') {
    const diff = daysBetween(baseDate, targetDateStr);
    return diff >= 0 && diff % interval === 0;
  }

  if (recurrence === 'weekdays') {
    const day = targetDt.getDay();
    return day >= 1 && day <= 5;
  }

  if (recurrence === 'weekly' || recurrence === 'custom') {
    const days = Array.isArray(schedule.recurrenceDays) && schedule.recurrenceDays.length > 0
      ? schedule.recurrenceDays
      : [JS_DAY_TO_CODE[baseDt.getDay()]];

    if (recurrence === 'custom' && (!Array.isArray(schedule.recurrenceDays) || schedule.recurrenceDays.length === 0)) {
      const diff = daysBetween(baseDate, targetDateStr);
      return diff >= 0 && diff % interval === 0;
    }

    if (!days.includes(targetCode)) return false;
    const baseMon = getMondayStart(baseDt);
    const targetMon = getMondayStart(targetDt);
    const weeksDiff = Math.round((targetMon.getTime() - baseMon.getTime()) / (7 * 86400000));
    return weeksDiff >= 0 && weeksDiff % interval === 0;
  }

  if (recurrence === 'monthly') {
    const monthsDiff =
      (targetDt.getFullYear() - baseDt.getFullYear()) * 12 +
      (targetDt.getMonth() - baseDt.getMonth());
    if (monthsDiff < 0 || monthsDiff % interval !== 0) return false;
    const lastDayOfTargetMonth = new Date(targetDt.getFullYear(), targetDt.getMonth() + 1, 0).getDate();
    const desiredDay = Math.min(baseDt.getDate(), lastDayOfTargetMonth);
    return targetDt.getDate() === desiredDay;
  }

  if (recurrence === 'yearly') {
    const yearsDiff = targetDt.getFullYear() - baseDt.getFullYear();
    if (yearsDiff < 0 || yearsDiff % interval !== 0) return false;
    return targetDt.getMonth() === baseDt.getMonth() && targetDt.getDate() === baseDt.getDate();
  }

  return baseDate === targetDateStr;
}

/**
 * Expand schedules into virtual occurrences across [startDate, endDate] inclusive.
 */
export function expandScheduleOccurrences(schedules = [], startDate, endDate) {
  if (!startDate || !endDate || startDate > endDate) return [];
  const occurrences = [];
  let cursor = startDate;
  let guard = 0;

  while (cursor <= endDate && guard < 400) {
    for (const s of schedules) {
      if (scheduleOccursOnDate(s, cursor)) {
        const recurring = isRecurringSchedule(s);
        const completed = isScheduleCompletedOnDate(s, cursor);
        occurrences.push({
          ...s,
          occurrenceDate: cursor,
          isRecurringInstance: recurring,
          effectiveStatus: completed ? 'Completed' : (s.status === 'Completed' && recurring ? 'Scheduled' : s.status),
          completedOnDate: completed,
        });
      }
    }
    cursor = addDays(cursor, 1);
    guard += 1;
  }

  return occurrences.sort((a, b) =>
    `${a.occurrenceDate} ${a.startTime}`.localeCompare(`${b.occurrenceDate} ${b.startTime}`)
  );
}

/**
 * Check if two schedule occurrences on the same date overlap in time.
 */
export function timeBlocksOverlap(aStartStr, aEndStr, bStartStr, bEndStr) {
  const aStart = timeToMinutes(aStartStr);
  const aEnd = timeToMinutes(aEndStr);
  const bStart = timeToMinutes(bStartStr);
  const bEnd = timeToMinutes(bEndStr);
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) return false;
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Find conflicts for a candidate schedule across a horizon (default 90 days for recurring, or exact date for single).
 */
export function findScheduleConflicts(candidate, existingSchedules = [], ignoreId = null) {
  if (!candidate || candidate.status === 'Cancelled' || !candidate.date) return [];
  const recurring = isRecurringSchedule(candidate);
  const horizonEnd = recurring
    ? (candidate.recurrenceEndDate && candidate.recurrenceEndDate < addDays(candidate.date, 90)
        ? candidate.recurrenceEndDate
        : addDays(candidate.date, 90))
    : candidate.date;

  const conflicts = [];
  const seenIds = new Set();
  let cursor = candidate.date;
  let guard = 0;

  while (cursor <= horizonEnd && guard < 95) {
    if (scheduleOccursOnDate({ ...candidate, id: ignoreId || '__candidate__' }, cursor)) {
      for (const other of existingSchedules) {
        if (!other || other.id === ignoreId || other.status === 'Cancelled') continue;
        if (seenIds.has(other.id)) continue;
        if (scheduleOccursOnDate(other, cursor) && timeBlocksOverlap(candidate.startTime, candidate.endTime, other.startTime, other.endTime)) {
          seenIds.add(other.id);
          conflicts.push({
            schedule: other,
            conflictDate: cursor,
          });
        }
      }
    }
    if (!recurring) break;
    cursor = addDays(cursor, 1);
    guard += 1;
  }

  return conflicts;
}

export function getScheduleDurationMinutes(schedule) {
  const s = timeToMinutes(schedule?.startTime);
  const e = timeToMinutes(schedule?.endTime);
  if (s === null || e === null || e <= s) return 0;
  return e - s;
}

export function formatRecurrenceLabel(schedule) {
  const r = String(schedule?.recurrence || 'none').toLowerCase();
  if (r === 'none' || !r) return '';
  const interval = Number(schedule?.recurrenceInterval || 1);
  if (r === 'daily') return interval > 1 ? `Every ${interval} days` : 'Daily';
  if (r === 'weekdays') return 'Mon–Fri';
  if (r === 'weekly') {
    const days = Array.isArray(schedule?.recurrenceDays) && schedule.recurrenceDays.length
      ? ` (${schedule.recurrenceDays.join(', ')})`
      : '';
    return (interval > 1 ? `Every ${interval} wks` : 'Weekly') + days;
  }
  if (r === 'monthly') return interval > 1 ? `Every ${interval} mos` : 'Monthly';
  if (r === 'yearly') return interval > 1 ? `Every ${interval} yrs` : 'Yearly';
  if (r === 'custom') {
    const days = Array.isArray(schedule?.recurrenceDays) && schedule.recurrenceDays.length
      ? schedule.recurrenceDays.join(', ')
      : `every ${interval}d`;
    return `Custom (${days})`;
  }
  return r;
}
