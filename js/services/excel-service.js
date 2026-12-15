/**
 * Excel (.xlsx / .xls) & CSV Import/Export Engine powered by local vendored SheetJS.
 * - Lazy-loads ./js/vendor/xlsx.full.min.js once on demand (cached offline by Service Worker)
 * - Normalizes Excel serial dates/times, strings, priorities, recurrences, reminders, and statuses
 * - Validates rows, detects duplicates & scheduling conflicts, and exports templates/filtered schedules
 */
import { COLLECTIONS } from '../utils/constants.js';
import { addDays, todayDateStr } from '../utils/dates.js';
import { expandScheduleOccurrences, findScheduleConflicts } from '../utils/recurrence.js';
import { cleanText, isValidDateStr, isValidTimeStr, validateRecord } from '../utils/validation.js';

let xlsxLoadPromise = null;

export async function loadSheetJs() {
  if (typeof window !== 'undefined' && window.XLSX) return window.XLSX;
  if (xlsxLoadPromise) return xlsxLoadPromise;

  xlsxLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './js/vendor/xlsx.full.min.js';
    script.async = true;
    script.onload = () => {
      if (window.XLSX) resolve(window.XLSX);
      else reject(new Error('SheetJS loaded but window.XLSX is unavailable.'));
    };
    script.onerror = () => {
      xlsxLoadPromise = null;
      reject(new Error('Failed to load local SheetJS Excel library.'));
    };
    document.head.appendChild(script);
  });

  return xlsxLoadPromise;
}

export const EXCEL_FIELD_DEFS = [
  { key: 'id', label: 'Schedule ID', aliases: ['schedule id', 'id', 'record id', 'sch id'], required: false },
  { key: 'title', label: 'Activity Title *', aliases: ['activity title', 'title', 'activity', 'subject', 'name', 'course', 'session'], required: true },
  { key: 'date', label: 'Date *', aliases: ['date', 'start date', 'schedule date', 'day'], required: true },
  { key: 'startTime', label: 'Start Time *', aliases: ['start time', 'start', 'from', 'begin', 'begins'], required: true },
  { key: 'endTime', label: 'End Time *', aliases: ['end time', 'end', 'to', 'finish', 'ends'], required: true },
  { key: 'category', label: 'Category', aliases: ['category', 'type', 'group', 'tag'], required: false },
  { key: 'description', label: 'Description', aliases: ['description', 'notes', 'details', 'agenda'], required: false },
  { key: 'priority', label: 'Priority', aliases: ['priority', 'importance', 'urgency'], required: false },
  { key: 'recurrence', label: 'Recurrence', aliases: ['recurrence', 'repeat', 'frequency'], required: false },
  { key: 'reminderMinutes', label: 'Reminder', aliases: ['reminder', 'reminder minutes', 'alert', 'notify'], required: false },
  { key: 'status', label: 'Status', aliases: ['status', 'state', 'completion'], required: false },
  { key: 'location', label: 'Location', aliases: ['location', 'room', 'venue', 'place', 'link'], required: false },
];

export const EXPORT_COLUMNS = [
  'Schedule ID',
  'Activity Title',
  'Date',
  'Start Time',
  'End Time',
  'Category',
  'Description',
  'Priority',
  'Recurrence',
  'Reminder',
  'Status',
  'Location',
];

export function excelSerialToDateStr(serial) {
  const num = Number(serial);
  if (!Number.isFinite(num) || num < 1) return '';
  const utcMs = Date.UTC(1899, 11, 30) + Math.floor(num) * 86400000;
  const dt = new Date(utcMs);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeDateCell(raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return excelSerialToDateStr(raw);
  }

  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const iso = s.slice(0, 10);
    return isValidDateStr(iso) ? iso : '';
  }

  // Numeric string representing Excel serial
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    return excelSerialToDateStr(Number(s));
  }

  // DD/MM/YYYY or DD-MM-YYYY or MM/DD/YYYY
  const slashMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const y = Number(slashMatch[3]);
    let day = a;
    let month = b;
    // Disambiguate MM/DD vs DD/MM when second part > 12
    if (b > 12 && a <= 12) {
      month = a;
      day = b;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return '';
}

export function normalizeTimeCell(raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${String(raw.getHours()).padStart(2, '0')}:${String(raw.getMinutes()).padStart(2, '0')}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const frac = raw >= 1 ? raw % 1 : raw;
    if (frac < 0) return '';
    const totalMins = Math.round(frac * 24 * 60) % 1440;
    const hh = Math.floor(totalMins / 60);
    const mm = totalMins % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  const s = String(raw).trim();
  if (!s) return '';

  const m = s.match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (m) {
    let hh = Number(m[1]);
    const mm = Number(m[2]);
    const ampm = m[3] ? m[3].toUpperCase() : '';
    if (ampm === 'PM' && hh < 12) hh += 12;
    if (ampm === 'AM' && hh === 12) hh = 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }

  // Handle simple integer hour like "9 AM" or "14"
  const hrOnly = s.match(/^(\d{1,2})\s*(AM|PM)$/i);
  if (hrOnly) {
    let hh = Number(hrOnly[1]);
    const ampm = hrOnly[2].toUpperCase();
    if (ampm === 'PM' && hh < 12) hh += 12;
    if (ampm === 'AM' && hh === 12) hh = 0;
    if (hh >= 0 && hh <= 23) return `${String(hh).padStart(2, '0')}:00`;
  }

  return '';
}

function normalizeReminderCell(raw) {
  if (raw === null || raw === undefined || raw === '') return 'none';
  const s = String(raw).trim().toLowerCase();
  if (!s || s === 'none' || s === 'no' || s === 'off') return 'none';
  const numMatch = s.match(/\d+/);
  if (numMatch) {
    if (s.includes('hour') || s.includes('hr')) return String(Number(numMatch[0]) * 60);
    if (s.includes('day')) return String(Number(numMatch[0]) * 1440);
    return numMatch[0];
  }
  return '15';
}

function normalizeRecurrenceCell(raw) {
  if (!raw) return 'none';
  const s = String(raw).trim().toLowerCase();
  if (['daily', 'day', 'every day'].includes(s)) return 'daily';
  if (['weekdays', 'weekday', 'mon-fri'].includes(s)) return 'weekdays';
  if (['weekly', 'week', 'every week'].includes(s)) return 'weekly';
  if (['monthly', 'month', 'every month'].includes(s)) return 'monthly';
  if (['yearly', 'annual', 'year'].includes(s)) return 'yearly';
  if (['custom'].includes(s)) return 'custom';
  return 'none';
}

function normalizePriorityCell(raw) {
  const s = String(raw || 'medium').trim().toLowerCase();
  if (['low', 'medium', 'high', 'urgent'].includes(s)) return s;
  return 'medium';
}

function normalizeStatusCell(raw) {
  const s = String(raw || 'Scheduled').trim().toLowerCase();
  if (s === 'completed' || s === 'done') return 'Completed';
  if (s === 'in progress' || s === 'active') return 'In Progress';
  if (s === 'cancelled' || s === 'canceled') return 'Cancelled';
  return 'Scheduled';
}

export async function parseWorkbookFile(file) {
  const XLSX = await loadSheetJs();
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false, raw: true });
  return { workbook, sheetNames: workbook.SheetNames || [] };
}

export function readSheetMatrix(workbook, sheetName) {
  const XLSX = window.XLSX;
  if (!XLSX) throw new Error('SheetJS is not loaded.');
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return { headers: [], rows: [] };

  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false });
  if (matrix.length === 0) return { headers: [], rows: [] };

  const rawHeaders = matrix[0].map((h, idx) => cleanText(h, 120) || `Column ${idx + 1}`);
  const rows = matrix.slice(1).filter((r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== ''));
  return { headers: rawHeaders, rows };
}

export function autoMapHeaders(headers = []) {
  const mapping = {};
  const normalized = headers.map((h) => String(h || '').trim().toLowerCase().replace(/[_-]+/g, ' '));

  for (const field of EXCEL_FIELD_DEFS) {
    let matchedIdx = -1;
    for (let i = 0; i < normalized.length; i++) {
      const h = normalized[i];
      if (field.aliases.includes(h) || h === field.key.toLowerCase()) {
        matchedIdx = i;
        break;
      }
    }
    if (matchedIdx === -1) {
      for (let i = 0; i < normalized.length; i++) {
        const h = normalized[i];
        if (field.aliases.some((a) => h.includes(a))) {
          matchedIdx = i;
          break;
        }
      }
    }
    mapping[field.key] = matchedIdx;
  }
  return mapping;
}

/**
 * Inspect mapped rows: normalize, validate, detect duplicates & scheduling conflicts.
 */
export function evaluateImportRows({ rows, mapping, existingSchedules = [] }) {
  const existingById = new Map(existingSchedules.map((s) => [s.id, s]));
  const existingSigSet = new Set(
    existingSchedules.map((s) => `${s.title.toLowerCase()}::${s.date}::${s.startTime}::${s.endTime}`)
  );

  const batchRecordsForConflictCheck = [];
  const results = [];

  rows.forEach((row, idx) => {
    const readCol = (key) => {
      const colIdx = mapping[key];
      if (colIdx === undefined || colIdx === null || colIdx < 0) return '';
      return row[colIdx] ?? '';
    };

    const rawId = cleanText(readCol('id'), 120);
    const title = cleanText(readCol('title'), 200);
    const date = normalizeDateCell(readCol('date'));
    const startTime = normalizeTimeCell(readCol('startTime'));
    const endTime = normalizeTimeCell(readCol('endTime'));
    const category = cleanText(readCol('category') || 'Other', 60) || 'Other';
    const description = cleanText(readCol('description'), 5000);
    const priority = normalizePriorityCell(readCol('priority'));
    const recurrence = normalizeRecurrenceCell(readCol('recurrence'));
    const reminderMinutes = normalizeReminderCell(readCol('reminderMinutes'));
    const status = normalizeStatusCell(readCol('status'));
    const location = cleanText(readCol('location'), 160);

    const candidate = {
      ...(rawId ? { id: rawId } : {}),
      title,
      date,
      startTime,
      endTime,
      category,
      description,
      priority,
      recurrence,
      reminderMinutes,
      status,
      location,
    };

    const validation = validateRecord(COLLECTIONS.SCHEDULES, candidate);
    const rowErrors = [...validation.errors];

    if (!isValidDateStr(date)) {
      if (!rowErrors.some((e) => e.toLowerCase().includes('date'))) rowErrors.push('Invalid or missing date.');
    }
    if (!isValidTimeStr(startTime)) {
      if (!rowErrors.some((e) => e.toLowerCase().includes('start time'))) rowErrors.push('Invalid or missing start time.');
    }
    if (!isValidTimeStr(endTime)) {
      if (!rowErrors.some((e) => e.toLowerCase().includes('end time'))) rowErrors.push('Invalid or missing end time.');
    }

    const sig = `${title.toLowerCase()}::${date}::${startTime}::${endTime}`;
    const duplicateById = Boolean(rawId && existingById.has(rawId));
    const duplicateBySignature = Boolean(title && date && startTime && endTime && existingSigSet.has(sig));
    const isDuplicate = duplicateById || duplicateBySignature;

    let conflicts = [];
    if (validation.valid) {
      conflicts = findScheduleConflicts(
        validation.sanitized,
        [...existingSchedules, ...batchRecordsForConflictCheck],
        duplicateById ? rawId : null
      );
      if (!isDuplicate) {
        batchRecordsForConflictCheck.push({ ...validation.sanitized, id: rawId || `__import_row_${idx}` });
      }
    }

    results.push({
      rowNumber: idx + 2, // 1-based spreadsheet row (row 1 = header)
      valid: rowErrors.length === 0,
      errors: [...new Set(rowErrors)],
      isDuplicate,
      duplicateReason: duplicateById ? 'Matching Schedule ID' : duplicateBySignature ? 'Same Title + Date + Time' : '',
      conflicts,
      include: rowErrors.length === 0,
      record: {
        ...validation.sanitized,
        ...(rawId ? { id: rawId } : {}),
      },
    });
  });

  return results;
}

export function buildExportRows(schedules, { scope = 'all', date = todayDateStr(), weekStart = 'monday', rangeStart = '', rangeEnd = '', expandRecurring = true } = {}) {
  let start = '';
  let end = '';
  const ref = date || todayDateStr();

  if (scope === 'day') {
    start = ref;
    end = ref;
  } else if (scope === 'week') {
    const [y, m, d] = ref.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const day = dt.getDay();
    const offset = weekStart === 'sunday' ? day : (day === 0 ? 6 : day - 1);
    const s = new Date(dt);
    s.setDate(dt.getDate() - offset);
    start = `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`;
    end = addDays(start, 6);
  } else if (scope === 'month') {
    const ym = ref.slice(0, 7);
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    start = `${ym}-01`;
    end = `${ym}-${String(lastDay).padStart(2, '0')}`;
  } else if (scope === 'year') {
    const yr = ref.slice(0, 4);
    start = `${yr}-01-01`;
    end = `${yr}-12-31`;
  } else if (scope === 'range') {
    start = rangeStart || ref;
    end = rangeEnd || start;
  }

  let list;
  if (scope === 'all' || !start || !end) {
    list = [...schedules].sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  } else if (expandRecurring) {
    list = expandScheduleOccurrences(schedules, start, end).map((occ) => ({
      ...occ,
      date: occ.occurrenceDate,
      status: occ.effectiveStatus || occ.status,
    }));
  } else {
    list = schedules
      .filter((s) => s.date >= start && s.date <= end)
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }

  return list.map((s) => [
    s.id || '',
    s.title || '',
    s.date || '',
    s.startTime || '',
    s.endTime || '',
    s.category || 'Other',
    s.description || '',
    s.priority || 'medium',
    s.recurrence || 'none',
    s.reminderMinutes ?? 'none',
    s.status || 'Scheduled',
    s.location || '',
  ]);
}

export async function exportSchedulesToFile({ format = 'xlsx', filename = 'aurora-timetable', rows = [] }) {
  const XLSX = await loadSheetJs();
  const sheetData = [EXPORT_COLUMNS, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 24 }, { wch: 28 }, { wch: 12 }, { wch: 11 }, { wch: 11 },
    { wch: 14 }, { wch: 32 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 18 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Timetable');

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  XLSX.writeFile(wb, `${filename}.xlsx`);
}

export async function downloadSampleTemplate(format = 'xlsx') {
  const today = todayDateStr();
  const sampleRows = [
    ['', 'Morning Deep Study', today, '08:00', '09:30', 'Study', 'Algorithms & data structures', 'high', 'weekdays', '15', 'Scheduled', 'Study Desk'],
    ['', 'Team Standup', today, '10:00', '10:30', 'Meetings', 'Daily project sync', 'medium', 'daily', '5', 'Scheduled', 'Google Meet'],
    ['', 'Evening Workout', addDays(today, 1), '18:00', '19:00', 'Fitness', 'Cardio + strength training', 'medium', 'weekly', '30', 'Scheduled', 'Gym'],
  ];
  await exportSchedulesToFile({
    format,
    filename: 'aurora-timetable-template',
    rows: sampleRows,
  });
}

export function buildStudyExportTables({ subjects = [], topics = [], sessions = [], goals = [], activityLogs = [] } = {}) {
  const subjectMap = new Map(subjects.map((s) => [s.id, s.title]));
  const topicMap = new Map(topics.map((t) => [t.id, t.title]));

  return {
    Study_Sessions: [
      ['ID', 'Title', 'Subject', 'Topic', 'Mode', 'Date', 'Start Time', 'End Time', 'Duration (min)', 'Planned (min)', 'Breaks', 'Notes'],
      ...sessions.map((s) => [
        s.id || '',
        s.title || '',
        subjectMap.get(s.subjectId) || '',
        topicMap.get(s.topicId) || '',
        s.mode || 'manual',
        s.date || '',
        s.startTime || '',
        s.endTime || '',
        Math.round(Number(s.durationSeconds || 0) / 60),
        Math.round(Number(s.plannedSeconds || 0) / 60),
        Number(s.breaksTaken || 0),
        s.notes || '',
      ]),
    ],
    Study_Subjects: [
      ['ID', 'Title', 'Color', 'Target Hours/Week', 'Priority', 'Status', 'Description'],
      ...subjects.map((s) => [
        s.id || '', s.title || '', s.color || '', Number(s.targetHoursPerWeek || 0),
        s.priority || 'medium', s.status || 'Active', s.description || '',
      ]),
    ],
    Study_Topics: [
      ['ID', 'Subject', 'Title', 'Estimated (min)', 'Completed (min)', 'Mastery', 'Status'],
      ...topics.map((t) => [
        t.id || '', subjectMap.get(t.subjectId) || '', t.title || '',
        Number(t.estimatedMinutes || 0), Number(t.completedMinutes || 0),
        t.masteryLevel || 'Not Started', t.status || 'active',
      ]),
    ],
    Study_Goals: [
      ['ID', 'Title', 'Subject', 'Period', 'Target (min)', 'Current (min)', 'Status'],
      ...goals.map((g) => [
        g.id || '', g.title || '', subjectMap.get(g.subjectId) || 'All Subjects',
        g.period || 'daily', Number(g.targetMinutes || 0), Number(g.currentMinutes || 0), g.status || 'Active',
      ]),
    ],
    Website_Activity: [
      ['ID', 'Source', 'Category', 'Domain', 'Title', 'Date', 'Duration (min)', 'Productive'],
      ...activityLogs.map((a) => [
        a.id || '', a.source || 'web', a.channelOrCategory || '', a.domain || '',
        a.title || '', a.date || '', Math.round(Number(a.durationSeconds || 0) / 60),
        a.productive !== false ? 'Yes' : 'No',
      ]),
    ],
  };
}

export async function exportStudyWorkbook(data = {}, filename = `personal-pa-study-${todayDateStr()}`) {
  const XLSX = await loadSheetJs();
  const tables = buildStudyExportTables(data);
  const wb = XLSX.utils.book_new();
  for (const [sheetName, aoa] of Object.entries(tables)) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }
  XLSX.writeFile(wb, `${filename}.xlsx`);
}
