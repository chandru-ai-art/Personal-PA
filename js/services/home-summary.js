/**
 * Pure Home Dashboard Data Selectors (Unit-Testable)
 * Computes task summary, upcoming tasks (3–5), upcoming events (2–3), and study reminder state
 */
import { priorityWeight } from '../utils/helpers.js';

export function computeTaskSummary(todos = [], today = '') {
  const total = todos.length;
  const completed = todos.filter((t) => t.status === 'completed').length;
  const pending = total - completed;
  const todayOpen = todos.filter((t) => t.status !== 'completed' && (t.dueDate === today || t.myDay)).length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, pending, todayOpen, percent };
}

export function computeTaskBreakdown(todos = [], today = '') {
  const summary = computeTaskSummary(todos, today);
  const dueToday = todos.filter((t) => t.status !== 'completed' && t.dueDate === today).length;
  const overdue = todos.filter((t) => t.status !== 'completed' && Boolean(t.dueDate) && t.dueDate < today).length;
  return { ...summary, open: summary.pending, dueToday, overdue };
}

export function computeHabitSummary(habits = [], today = '') {
  const totalHabits = habits.length;
  const completedToday = habits.filter(
    (h) => Array.isArray(h.completions) && h.completions.includes(today)
  ).length;
  const completionPercent = totalHabits > 0 ? Math.round((completedToday / totalHabits) * 100) : 0;
  const bestStreak = habits.reduce(
    (max, h) => Math.max(max, Number(h.streak || h.bestStreak || (Array.isArray(h.completions) ? h.completions.length : 0))),
    0
  );
  return { totalHabits, completedToday, completionPercent, bestStreak };
}

export function computeGoalSummary(goals = []) {
  const totalGoals = goals.length;
  const completedGoals = goals.filter(
    (g) => g.status === 'completed' || Number(g.progress || 0) >= 100
  ).length;
  const activeGoals = Math.max(0, totalGoals - completedGoals);
  const avgProgress = totalGoals > 0
    ? Math.round(goals.reduce((sum, g) => sum + Math.min(100, Math.max(0, Number(g.progress || 0))), 0) / totalGoals)
    : 0;
  return { totalGoals, completedGoals, activeGoals, avgProgress };
}

export function selectUpcomingTasks(todos = [], today = '', limit = 5) {
  const pending = todos.filter((t) => t.status !== 'completed');
  return [...pending]
    .sort((a, b) => {
      const aToday = a.dueDate === today || a.myDay ? 0 : 1;
      const bToday = b.dueDate === today || b.myDay ? 0 : 1;
      if (aToday !== bToday) return aToday - bToday;
      const ad = a.dueDate || '9999-12-31';
      const bd = b.dueDate || '9999-12-31';
      if (ad !== bd) return ad.localeCompare(bd);
      return priorityWeight(b.priority) - priorityWeight(a.priority);
    })
    .slice(0, limit);
}

export function selectUpcomingEvents(events = [], today = '', limit = 3) {
  return events
    .filter((ev) => {
      const end = ev.endDate || ev.startDate || '';
      return Boolean(ev.startDate) && end >= today && ev.status !== 'cancelled';
    })
    .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || '') || (a.startTime || '').localeCompare(b.startTime || ''))
    .slice(0, limit);
}

export function shouldShowStudyReminder({ activeTimer, dailyProgress }) {
  if (activeTimer) return false;
  if (!dailyProgress || dailyProgress.met) return false;
  return Number(dailyProgress.remainingMinutes || 0) > 0;
}
