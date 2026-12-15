/**
 * Input validation and untrusted JSON sanitization utilities.
 */
import { COLLECTIONS } from './constants.js';
import { timeToMinutes } from './dates.js';

export function cleanText(value, maxLen = 2000) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u0000/g, '').trim().slice(0, maxLen);
}

export function isValidDateStr(str) {
  if (!str) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str));
}

export function isValidTimeStr(str) {
  if (!str) return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(str));
}

export function validateRecord(collection, input) {
  const errors = [];
  const data = { ...input };

  data.title = cleanText(data.title || data.name || '', 200);
  data.description = cleanText(data.description || '', 5000);

  if (
    collection !== COLLECTIONS.SETTINGS &&
    collection !== COLLECTIONS.ACTIVITY_LOG &&
    collection !== COLLECTIONS.SYNC_METADATA &&
    collection !== COLLECTIONS.HABIT_LOGS &&
    !data.title
  ) {
    errors.push('Title is required.');
  }

  if (collection === COLLECTIONS.SCHEDULES) {
    if (!isValidDateStr(data.date)) errors.push('Valid date (YYYY-MM-DD) is required.');
    if (!isValidTimeStr(data.startTime)) errors.push('Valid start time is required.');
    if (!isValidTimeStr(data.endTime)) errors.push('Valid end time is required.');
    const s = timeToMinutes(data.startTime);
    const e = timeToMinutes(data.endTime);
    if (s !== null && e !== null && e <= s) {
      errors.push('End time must be after start time.');
    }
    data.category = cleanText(data.category || 'Other', 60);
    data.location = cleanText(data.location || '', 160);
    data.priority = ['low', 'medium', 'high', 'urgent'].includes(data.priority) ? data.priority : 'medium';
    data.status = cleanText(data.status || 'Scheduled', 40);
    data.reminderMinutes = cleanText(data.reminderMinutes || 'none', 16);
    const validRecurrences = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'];
    const rec = String(data.recurrence || 'none').toLowerCase();
    data.recurrence = validRecurrences.includes(rec) ? rec : 'none';
    const intervalNum = Number(data.recurrenceInterval ?? 1);
    data.recurrenceInterval = Number.isFinite(intervalNum) && intervalNum >= 1 ? Math.min(365, Math.round(intervalNum)) : 1;
    data.recurrenceDays = Array.isArray(data.recurrenceDays)
      ? [...new Set(data.recurrenceDays.map((d) => String(d).toUpperCase()).filter((d) => ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].includes(d)))]
      : [];
    data.recurrenceEndDate = data.recurrenceEndDate && isValidDateStr(data.recurrenceEndDate) ? data.recurrenceEndDate : '';
    if (data.recurrenceEndDate && isValidDateStr(data.date) && data.recurrenceEndDate < data.date) {
      errors.push('Recurrence end date cannot be before schedule start date.');
    }
    data.recurrenceExceptions = Array.isArray(data.recurrenceExceptions)
      ? [...new Set(data.recurrenceExceptions.filter(isValidDateStr))].sort()
      : [];
    data.completedDates = Array.isArray(data.completedDates)
      ? [...new Set(data.completedDates.filter(isValidDateStr))].sort()
      : [];
  }

  if (collection === COLLECTIONS.TODOS) {
    if (data.dueDate && !isValidDateStr(data.dueDate)) {
      errors.push('Due date must be a valid YYYY-MM-DD date.');
    }
    if (data.dueTime && !isValidTimeStr(data.dueTime)) {
      errors.push('Due time must be valid HH:MM format.');
    }
    data.priority = ['low', 'medium', 'high', 'urgent'].includes(data.priority) ? data.priority : 'medium';
    data.category = cleanText(data.category || 'Personal', 60);
    data.status = ['pending', 'completed'].includes(data.status) ? data.status : 'pending';
    data.myDay = Boolean(data.myDay);
    data.important = Boolean(data.important);
    data.projectId = data.projectId ? cleanText(data.projectId, 100) : '';
  }

  if (collection === COLLECTIONS.EVENTS) {
    if (!isValidDateStr(data.startDate)) errors.push('Start date is required.');
    const endDate = data.endDate || data.startDate;
    if (!isValidDateStr(endDate)) errors.push('End date must be valid.');
    if (isValidDateStr(data.startDate) && isValidDateStr(endDate) && endDate < data.startDate) {
      errors.push('End date cannot be before start date.');
    }
    if (data.startTime && !isValidTimeStr(data.startTime)) errors.push('Start time must be valid.');
    if (data.endTime && !isValidTimeStr(data.endTime)) errors.push('End time must be valid.');
    if (data.startDate === endDate && data.startTime && data.endTime) {
      if (timeToMinutes(data.endTime) <= timeToMinutes(data.startTime)) {
        errors.push('End time must be after start time on single-day events.');
      }
    }
    data.endDate = endDate;
    data.location = cleanText(data.location || '', 160);
    data.category = cleanText(data.category || 'Other', 60);
    data.priority = ['low', 'medium', 'high', 'urgent'].includes(data.priority) ? data.priority : 'medium';
    data.reminderMinutes = cleanText(data.reminderMinutes || 'none', 16);
    data.status = cleanText(data.status || 'upcoming', 40);
  }

  if (collection === COLLECTIONS.PROJECTS) {
    if (data.startDate && !isValidDateStr(data.startDate)) errors.push('Invalid start date.');
    if (data.deadline && !isValidDateStr(data.deadline)) errors.push('Invalid deadline date.');
    if (data.startDate && data.deadline && data.deadline < data.startDate) {
      errors.push('Deadline cannot be before start date.');
    }
    data.category = cleanText(data.category || 'Personal', 60);
    data.priority = ['low', 'medium', 'high', 'urgent'].includes(data.priority) ? data.priority : 'medium';
    data.status = cleanText(data.status || 'Planning', 40);
    const pct = Number(data.progress ?? 0);
    data.progress = Number.isFinite(pct) ? Math.min(100, Math.max(0, Math.round(pct))) : 0;
  }

  if (collection === COLLECTIONS.NOTES) {
    data.content = cleanText(data.content || '', 50000);
    data.description = data.content.slice(0, 200);
    data.category = cleanText(data.category || 'General', 60);
    data.pinned = Boolean(data.pinned);
    data.tags = Array.isArray(data.tags)
      ? data.tags.map((t) => cleanText(t, 40)).filter(Boolean).slice(0, 20)
      : [];
    data.status = data.pinned ? 'pinned' : 'active';
  }

  if (collection === COLLECTIONS.HABITS) {
    if (data.startDate && !isValidDateStr(data.startDate)) errors.push('Invalid start date.');
    data.frequency = cleanText(data.frequency || 'Daily', 40);
    const target = Number(data.target ?? 1);
    data.target = Number.isFinite(target) && target >= 1 ? Math.min(31, Math.round(target)) : 1;
    data.completions = Array.isArray(data.completions)
      ? [...new Set(data.completions.filter(isValidDateStr))].sort()
      : [];
    data.category = cleanText(data.category || 'Personal', 60);
    data.reminderTime = data.reminderTime && isValidTimeStr(data.reminderTime) ? data.reminderTime : '';
    data.status = cleanText(data.status || 'active', 40);
  }

  if (collection === COLLECTIONS.HABIT_LOGS) {
    data.habitId = cleanText(data.habitId || '', 120);
    if (!data.habitId) errors.push('Habit ID is required.');
    if (!isValidDateStr(data.date)) errors.push('Valid log date is required.');
    data.completed = data.completed !== false;
    data.notes = cleanText(data.notes || '', 500);
    data.status = data.completed ? 'completed' : 'skipped';
  }

  if (collection === COLLECTIONS.GOALS) {
    if (data.targetDate && !isValidDateStr(data.targetDate)) errors.push('Target date must be YYYY-MM-DD.');
    data.category = cleanText(data.category || 'Personal', 60);
    data.priority = ['low', 'medium', 'high', 'urgent'].includes(data.priority) ? data.priority : 'medium';
    data.status = cleanText(data.status || 'In Progress', 40);
    const tv = Number(data.targetValue ?? 100);
    const cv = Number(data.currentValue ?? 0);
    data.targetValue = Number.isFinite(tv) && tv > 0 ? tv : 100;
    data.currentValue = Number.isFinite(cv) && cv >= 0 ? cv : 0;
    data.unit = cleanText(data.unit || '%', 40);
    const computedPct = data.targetValue > 0 ? Math.min(100, Math.max(0, Math.round((data.currentValue / data.targetValue) * 100))) : 0;
    const rawPct = data.progress !== undefined && data.progress !== null && data.progress !== '' ? Number(data.progress) : computedPct;
    data.progress = data.status === 'Completed' ? 100 : (Number.isFinite(rawPct) ? Math.min(100, Math.max(0, Math.round(rawPct))) : computedPct);
    const yr = Number(data.milestoneYear || (data.targetDate ? data.targetDate.slice(0, 4) : new Date().getFullYear()));
    data.milestoneYear = Number.isFinite(yr) ? String(yr) : String(new Date().getFullYear());
  }

  if (collection === COLLECTIONS.TIME_LOGS) {
    if (!isValidDateStr(data.date)) errors.push('Valid log date (YYYY-MM-DD) is required.');
    if (data.startTime && !isValidTimeStr(data.startTime)) errors.push('Start time must be HH:MM.');
    if (data.endTime && !isValidTimeStr(data.endTime)) errors.push('End time must be HH:MM.');
    const dur = Number(data.durationSeconds ?? 0);
    if (!Number.isFinite(dur) || dur <= 0) {
      errors.push('Tracked duration must be greater than 0 seconds.');
    }
    data.durationSeconds = Math.max(1, Math.round(Number.isFinite(dur) ? dur : 0));
    data.category = cleanText(data.category || 'Other', 60);
    data.scheduleId = cleanText(data.scheduleId || '', 120);
    data.taskId = cleanText(data.taskId || '', 120);
    data.notes = cleanText(data.notes || '', 1000);
    data.status = cleanText(data.status || 'completed', 40);
  }

  if (collection === COLLECTIONS.STUDY_SUBJECTS) {
    data.color = cleanText(data.color || '#6366F1', 24);
    const hrs = Number(data.targetHoursPerWeek ?? 5);
    data.targetHoursPerWeek = Number.isFinite(hrs) && hrs >= 0 ? Math.min(168, hrs) : 5;
    data.priority = ['low', 'medium', 'high', 'urgent'].includes(data.priority) ? data.priority : 'medium';
    data.status = cleanText(data.status || 'Active', 40);
  }

  if (collection === COLLECTIONS.STUDY_TOPICS) {
    data.subjectId = cleanText(data.subjectId || '', 120);
    if (!data.subjectId) errors.push('Subject is required for a topic.');
    const est = Number(data.estimatedMinutes ?? 60);
    const comp = Number(data.completedMinutes ?? 0);
    data.estimatedMinutes = Number.isFinite(est) && est >= 0 ? Math.min(100000, Math.round(est)) : 60;
    data.completedMinutes = Number.isFinite(comp) && comp >= 0 ? Math.min(100000, Math.round(comp)) : 0;
    data.masteryLevel = cleanText(data.masteryLevel || 'Not Started', 40);
    data.status = cleanText(data.status || (data.masteryLevel === 'Mastered' ? 'completed' : 'active'), 40);
  }

  if (collection === COLLECTIONS.STUDY_SESSIONS) {
    if (!isValidDateStr(data.date)) errors.push('Valid study session date (YYYY-MM-DD) is required.');
    if (data.startTime && !isValidTimeStr(data.startTime)) errors.push('Start time must be HH:MM.');
    if (data.endTime && !isValidTimeStr(data.endTime)) errors.push('End time must be HH:MM.');
    const dur = Number(data.durationSeconds ?? 0);
    if (!Number.isFinite(dur) || dur <= 0) {
      errors.push('Study session duration must be greater than 0 seconds.');
    }
    data.durationSeconds = Math.max(1, Math.round(Number.isFinite(dur) ? dur : 0));
    const planned = Number(data.plannedSeconds ?? 0);
    data.plannedSeconds = Number.isFinite(planned) && planned >= 0 ? Math.round(planned) : 0;
    const breaks = Number(data.breaksTaken ?? 0);
    data.breaksTaken = Number.isFinite(breaks) && breaks >= 0 ? Math.round(breaks) : 0;
    data.subjectId = cleanText(data.subjectId || '', 120);
    data.topicId = cleanText(data.topicId || '', 120);
    data.mode = ['stopwatch', 'countdown', 'pomodoro', 'manual'].includes(data.mode) ? data.mode : 'manual';
    data.notes = cleanText(data.notes || '', 2000);
    data.status = cleanText(data.status || 'completed', 40);
  }

  if (collection === COLLECTIONS.STUDY_GOALS) {
    data.subjectId = cleanText(data.subjectId || '', 120);
    data.period = ['daily', 'weekly'].includes(data.period) ? data.period : 'daily';
    const targetMin = Number(data.targetMinutes ?? 60);
    const curMin = Number(data.currentMinutes ?? 0);
    const streak = Number(data.streakDays ?? 0);
    if (!Number.isFinite(targetMin) || targetMin <= 0) {
      errors.push('Target minutes must be greater than 0.');
    }
    data.targetMinutes = Math.max(1, Math.round(Number.isFinite(targetMin) ? targetMin : 60));
    data.currentMinutes = Number.isFinite(curMin) && curMin >= 0 ? Math.round(curMin) : 0;
    data.streakDays = Number.isFinite(streak) && streak >= 0 ? Math.round(streak) : 0;
    data.status = cleanText(data.status || 'Active', 40);
  }

  if (collection === COLLECTIONS.STUDY_ACTIVITY_LOGS) {
    if (!isValidDateStr(data.date)) errors.push('Valid activity date (YYYY-MM-DD) is required.');
    data.source = ['web', 'youtube', 'manual'].includes(data.source) ? data.source : 'web';
    data.domain = cleanText(data.domain || '', 200);
    data.urlOrVideoId = cleanText(data.urlOrVideoId || '', 500);
    data.channelOrCategory = cleanText(data.channelOrCategory || '', 120);
    data.subjectId = cleanText(data.subjectId || '', 120);
    if (data.startTime && !isValidTimeStr(data.startTime)) errors.push('Start time must be HH:MM.');
    const dur = Number(data.durationSeconds ?? 0);
    data.durationSeconds = Number.isFinite(dur) && dur >= 0 ? Math.round(dur) : 0;
    data.productive = data.productive !== false;
    data.status = cleanText(data.status || 'logged', 40);
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitized: data,
  };
}

/**
 * Validate untrusted imported backup JSON structure.
 */
export function validateImportPayload(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root JSON must be an object.'], collections: null };
  }
  const source = raw.collections && typeof raw.collections === 'object' ? raw.collections : raw;
  const known = [
    COLLECTIONS.SCHEDULES,
    COLLECTIONS.TODOS,
    COLLECTIONS.EVENTS,
    COLLECTIONS.PROJECTS,
    COLLECTIONS.NOTES,
    COLLECTIONS.HABITS,
    COLLECTIONS.HABIT_LOGS,
    COLLECTIONS.GOALS,
    COLLECTIONS.TIME_LOGS,
    COLLECTIONS.SETTINGS,
    COLLECTIONS.ACTIVITY_LOG,
    COLLECTIONS.SYNC_METADATA,
    COLLECTIONS.STUDY_SUBJECTS,
    COLLECTIONS.STUDY_TOPICS,
    COLLECTIONS.STUDY_SESSIONS,
    COLLECTIONS.STUDY_GOALS,
    COLLECTIONS.STUDY_ACTIVITY_LOGS,
  ];
  const collections = {};
  let foundAny = false;
  for (const key of known) {
    if (source[key] !== undefined) {
      if (!Array.isArray(source[key])) {
        errors.push(`Collection "${key}" must be an array.`);
      } else {
        foundAny = true;
        const validRows = [];
        for (const item of source[key]) {
          if (!item || typeof item !== 'object' || !item.id || typeof item.id !== 'string') {
            errors.push(`Invalid record without string id in "${key}".`);
            continue;
          }
          const res = validateRecord(key, item);
          if (!res.valid && key !== COLLECTIONS.SETTINGS && key !== COLLECTIONS.ACTIVITY_LOG && key !== COLLECTIONS.SYNC_METADATA) {
            errors.push(`Invalid record "${item.id}" in "${key}": ${res.errors.join(' ')}`);
            continue;
          }
          validRows.push({
            ...item,
            ...res.sanitized,
            id: cleanText(item.id, 120),
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
          });
        }
        collections[key] = validRows;
      }
    }
  }
  if (!foundAny) {
    errors.push('No recognized Personal PA collections found in JSON.');
  }
  return {
    valid: errors.length === 0,
    errors,
    collections,
  };
}
