/**
 * Date and time formatting, parsing, and calendar calculation utilities.
 */

export function nowIso() {
  return new Date().toISOString();
}

export function todayDateStr() {
  return toLocalDateStr(new Date());
}

export function toLocalDateStr(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toLocalDateStr(dt);
}

export function formatDateDisplay(dateStr, formatPref = 'YYYY-MM-DD') {
  if (!dateStr) return 'No date';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const [y, m, d] = parts;
  const dt = new Date(y, m - 1, d);

  if (formatPref === 'DD/MM/YYYY') {
    return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
  }
  if (formatPref === 'MM/DD/YYYY') {
    return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`;
  }
  if (formatPref === 'MMM D, YYYY') {
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  return clean;
}

export function formatTimeDisplay(timeStr, timeFormat = '12h') {
  if (!timeStr) return '';
  const [hh, mm] = timeStr.split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return timeStr;
  if (timeFormat === '24h') {
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${period}`;
}

export function formatRelativeTime(isoStr) {
  if (!isoStr) return 'Never';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return isoStr;
  const diffSec = Math.round((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return dt.toLocaleDateString();
}

export function timeToMinutes(timeStr) {
  if (!timeStr || !timeStr.includes(':')) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function schedulesOverlap(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (a.date !== b.date) return false;
  if (a.status === 'Cancelled' || b.status === 'Cancelled') return false;
  const aStart = timeToMinutes(a.startTime);
  const aEnd = timeToMinutes(a.endTime);
  const bStart = timeToMinutes(b.startTime);
  const bEnd = timeToMinutes(b.endTime);
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) return false;
  return aStart < bEnd && bStart < aEnd;
}

export function getGreeting(hour = new Date().getHours()) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function getWeekDates(referenceDateStr, weekStart = 'monday') {
  const [y, m, d] = referenceDateStr.split('-').map(Number);
  const ref = new Date(y, m - 1, d);
  const day = ref.getDay(); // 0=Sun..6=Sat
  const offset = weekStart === 'sunday' ? day : (day === 0 ? 6 : day - 1);
  const start = new Date(ref);
  start.setDate(ref.getDate() - offset);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(start);
    cur.setDate(start.getDate() + i);
    days.push(toLocalDateStr(cur));
  }
  return days;
}

export function getMonthGridDates(year, monthIndex, weekStart = 'monday') {
  const firstDay = new Date(year, monthIndex, 1);
  const startDayOfWeek = firstDay.getDay();
  const lead = weekStart === 'sunday' ? startDayOfWeek : (startDayOfWeek === 0 ? 6 : startDayOfWeek - 1);
  const gridStart = new Date(year, monthIndex, 1 - lead);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(gridStart);
    dt.setDate(gridStart.getDate() + i);
    cells.push({
      dateStr: toLocalDateStr(dt),
      dayNumber: dt.getDate(),
      isCurrentMonth: dt.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function dateInRange(dateStr, startStr, endStr) {
  if (!dateStr) return false;
  if (startStr && dateStr < startStr) return false;
  if (endStr && dateStr > endStr) return false;
  return true;
}
