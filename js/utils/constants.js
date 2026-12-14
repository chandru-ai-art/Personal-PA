/**
 * Canonical constants, collections, Google Sheets tabs & columns, categories, and defaults.
 */
export const COLLECTIONS = {
  SCHEDULES: 'schedules',
  TODOS: 'todos',
  EVENTS: 'events',
  PROJECTS: 'projects',
  NOTES: 'notes',
  HABITS: 'habits',
  HABIT_LOGS: 'habit_logs',
  GOALS: 'goals',
  TIME_LOGS: 'time_logs',
  SETTINGS: 'settings',
  ACTIVITY_LOG: 'activity_log',
  SYNC_METADATA: 'sync_metadata',
  STUDY_SUBJECTS: 'study_subjects',
  STUDY_TOPICS: 'study_topics',
  STUDY_SESSIONS: 'study_sessions',
  STUDY_GOALS: 'study_goals',
  STUDY_ACTIVITY_LOGS: 'study_activity_logs',
};

export const SYNCABLE_COLLECTIONS = [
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

/**
 * Structured Google Sheets tabs inside "Personal PA Database".
 * Preserves all 10 existing v2 tabs and adds Goals & Time_Logs cleanly.
 */
export const SHEET_TABS = {
  [COLLECTIONS.SCHEDULES]: 'Schedules',
  [COLLECTIONS.TODOS]: 'Todos',
  [COLLECTIONS.EVENTS]: 'Events',
  [COLLECTIONS.PROJECTS]: 'Projects',
  [COLLECTIONS.NOTES]: 'Notes',
  [COLLECTIONS.HABITS]: 'Habits',
  [COLLECTIONS.HABIT_LOGS]: 'Habit_Logs',
  [COLLECTIONS.GOALS]: 'Goals',
  [COLLECTIONS.TIME_LOGS]: 'Time_Logs',
  [COLLECTIONS.SETTINGS]: 'Settings',
  [COLLECTIONS.ACTIVITY_LOG]: 'Activity_Log',
  [COLLECTIONS.SYNC_METADATA]: 'Sync_Metadata',
  [COLLECTIONS.STUDY_SUBJECTS]: 'Study_Subjects',
  [COLLECTIONS.STUDY_TOPICS]: 'Study_Topics',
  [COLLECTIONS.STUDY_SESSIONS]: 'Study_Sessions',
  [COLLECTIONS.STUDY_GOALS]: 'Study_Goals',
  [COLLECTIONS.STUDY_ACTIVITY_LOGS]: 'Study_Activity_Logs',
};

/**
 * Exact column headers for each Google Sheets tab (id is always column A).
 * New Schedule recurrence fields are appended after deleted_at to stay 100% backward-compatible.
 */
export const SHEET_COLUMNS = {
  [COLLECTIONS.SCHEDULES]: [
    'id', 'title', 'description', 'date', 'start_time', 'end_time',
    'category', 'priority', 'location', 'status', 'reminder_minutes',
    'created_at', 'updated_at', 'deleted_at',
    'recurrence', 'recurrence_interval', 'recurrence_days',
    'recurrence_end_date', 'recurrence_exceptions', 'completed_dates',
  ],
  [COLLECTIONS.TODOS]: [
    'id', 'title', 'description', 'priority', 'status', 'due_date', 'due_time',
    'category', 'project_id', 'my_day', 'important', 'completed_at',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.EVENTS]: [
    'id', 'title', 'description', 'start_date', 'end_date', 'start_time', 'end_time',
    'location', 'category', 'priority', 'reminder_minutes', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.PROJECTS]: [
    'id', 'title', 'description', 'category', 'start_date', 'deadline',
    'priority', 'status', 'progress', 'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.NOTES]: [
    'id', 'title', 'content', 'description', 'category', 'tags', 'pinned', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.HABITS]: [
    'id', 'title', 'description', 'frequency', 'target', 'start_date',
    'category', 'reminder_time', 'status', 'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.HABIT_LOGS]: [
    'id', 'habit_id', 'date', 'completed', 'notes', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.GOALS]: [
    'id', 'title', 'description', 'category', 'target_date', 'target_value',
    'current_value', 'unit', 'progress', 'priority', 'status', 'milestone_year',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.TIME_LOGS]: [
    'id', 'title', 'category', 'schedule_id', 'task_id', 'date',
    'start_time', 'end_time', 'duration_seconds', 'notes', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.SETTINGS]: [
    'id', 'title', 'theme', 'accent_color', 'sidebar_collapsed',
    'date_format', 'time_format', 'week_start', 'default_calendar_view',
    'notifications_enabled', 'browser_notifications_enabled', 'default_reminder_minutes',
    'daily_backup_enabled', 'sync_interval_minutes', 'custom_schedule_categories',
    'status', 'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.ACTIVITY_LOG]: [
    'id', 'title', 'description', 'action', 'target_collection', 'target_id', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.SYNC_METADATA]: [
    'id', 'collection', 'last_synced_at', 'device_id', 'schema_version', 'record_count', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.STUDY_SUBJECTS]: [
    'id', 'title', 'color', 'target_hours_per_week', 'priority', 'status', 'description',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.STUDY_TOPICS]: [
    'id', 'subject_id', 'title', 'estimated_minutes', 'completed_minutes', 'mastery_level',
    'status', 'description', 'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.STUDY_SESSIONS]: [
    'id', 'title', 'subject_id', 'topic_id', 'mode', 'date', 'start_time', 'end_time',
    'duration_seconds', 'planned_seconds', 'breaks_taken', 'notes', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.STUDY_GOALS]: [
    'id', 'title', 'subject_id', 'period', 'target_minutes', 'current_minutes',
    'streak_days', 'status', 'description', 'created_at', 'updated_at', 'deleted_at',
  ],
  [COLLECTIONS.STUDY_ACTIVITY_LOGS]: [
    'id', 'source', 'domain', 'url_or_video_id', 'title', 'channel_or_category', 'subject_id',
    'date', 'start_time', 'duration_seconds', 'productive', 'status',
    'created_at', 'updated_at', 'deleted_at',
  ],
};

export const SCHEDULE_CATEGORIES = [
  'Study',
  'College',
  'Work',
  'Projects',
  'Meetings',
  'Personal',
  'Fitness',
  'Other',
];

export const CATEGORY_COLORS = {
  Study: '#6366F1',
  College: '#A78BFA',
  Work: '#38BDF8',
  Projects: '#34D399',
  Meetings: '#FBBF24',
  Personal: '#FB7185',
  Fitness: '#10B981',
  Academic: '#A78BFA',
  Software: '#38BDF8',
  Health: '#34D399',
  Errands: '#FBBF24',
  Career: '#6366F1',
  Other: '#94A3B8',
};

export function getCategoryColor(category) {
  if (!category) return CATEGORY_COLORS.Other;
  if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
  const palette = ['#6366F1', '#A78BFA', '#38BDF8', '#34D399', '#FB7185', '#FBBF24'];
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

export const SCHEDULE_STATUSES = ['Scheduled', 'In Progress', 'Completed', 'Cancelled'];

export const RECURRENCE_OPTIONS = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'custom', label: 'Custom pattern' },
];

export const WEEKDAY_CODES = [
  { code: 'MO', jsDay: 1, short: 'Mon' },
  { code: 'TU', jsDay: 2, short: 'Tue' },
  { code: 'WE', jsDay: 3, short: 'Wed' },
  { code: 'TH', jsDay: 4, short: 'Thu' },
  { code: 'FR', jsDay: 5, short: 'Fri' },
  { code: 'SA', jsDay: 6, short: 'Sat' },
  { code: 'SU', jsDay: 0, short: 'Sun' },
];

export const TASK_PRIORITIES = [
  { value: 'low', label: 'Low', badge: 'badge-neutral' },
  { value: 'medium', label: 'Medium', badge: 'badge-info' },
  { value: 'high', label: 'High', badge: 'badge-warning' },
  { value: 'urgent', label: 'Urgent', badge: 'badge-danger' },
];

export const TASK_CATEGORIES = [
  'Personal',
  'Study',
  'College',
  'Work',
  'Projects',
  'Errands',
  'Health',
  'Other',
];

export const EVENT_CATEGORIES = [
  'College',
  'Hackathons',
  'Competitions',
  'Workshops',
  'Seminars',
  'Meetings',
  'Personal',
  'Family',
  'Other',
];

export const PROJECT_STATUSES = [
  'Planning',
  'Not Started',
  'In Progress',
  'On Hold',
  'Completed',
  'Archived',
];

export const PROJECT_CATEGORIES = [
  'Software',
  'Academic',
  'Work',
  'Research',
  'Design',
  'Personal',
  'Other',
];

export const NOTE_CATEGORIES = [
  'Personal',
  'Study',
  'Project Ideas',
  'Work',
  'Research',
  'General',
];

export const HABIT_FREQUENCIES = ['Daily', 'Weekdays', 'Weekends', 'Weekly'];

export const GOAL_CATEGORIES = [
  'Academic',
  'Career',
  'Personal',
  'Health',
  'Projects',
  'Study',
  'Financial',
  'Other',
];

export const GOAL_STATUSES = ['Not Started', 'In Progress', 'Completed', 'Paused'];

export const REMINDER_OPTIONS = [
  { value: 'none', label: 'No reminder' },
  { value: '0', label: 'At start time' },
  { value: '5', label: '5 minutes before' },
  { value: '15', label: '15 minutes before' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '1 hour before' },
  { value: '1440', label: '1 day before' },
];

export const ACCENT_COLORS = [
  { id: 'teal', label: 'Focus Teal', hex: '#0F766E' },
  { id: 'indigo', label: 'Aurora Indigo', hex: '#6366F1' },
  { id: 'violet', label: 'Soft Lavender', hex: '#A78BFA' },
  { id: 'blue', label: 'Sky Blue', hex: '#38BDF8' },
  { id: 'emerald', label: 'Mint Green', hex: '#34D399' },
  { id: 'rose', label: 'Coral', hex: '#FB7185' },
  { id: 'amber', label: 'Amber', hex: '#FBBF24' },
];

export const DEFAULT_PREFERENCES = {
  id: 'user_preferences',
  title: 'Workspace Preferences',
  description: 'User preferences and appearance configuration',
  theme: 'system',
  accentColor: 'teal',
  sidebarCollapsed: false,
  dateFormat: 'YYYY-MM-DD',
  timeFormat: '12h',
  weekStart: 'monday',
  defaultCalendarView: 'month',
  notificationsEnabled: false,
  browserNotificationsEnabled: false,
  defaultReminderMinutes: '15',
  dailyBackupEnabled: true,
  syncIntervalMinutes: 2,
  customScheduleCategories: [],
  isDefaultPlaceholder: true,
  status: 'active',
};

export const ROUTES = {
  overview: { title: 'Dashboard', subtitle: 'Futuristic Personal PA productivity command center' },
  tasks: { title: 'My Tasks', subtitle: 'Actionable to-dos, priorities & deadlines' },
  calendar: { title: 'Calendar', subtitle: 'Unified schedules, events & deadlines' },
  'daily-planner': { title: 'Daily Planner', subtitle: 'Hour-by-hour time blocks & daily focus' },
  'weekly-planner': { title: 'Weekly Planner', subtitle: '7-day timetable with drag-and-drop & copy week' },
  'monthly-planner': { title: 'Monthly Planner', subtitle: 'Monthly schedule grid & date inspector' },
  'yearly-goals': { title: 'Yearly Goals', subtitle: 'Jan–Dec overview, milestones & measurable goals' },
  timetable: { title: 'Timetable', subtitle: 'Daily, weekly, monthly & yearly timetable planner' },
  schedules: { title: 'My Schedules', subtitle: 'Time-blocked routines, recurrence & conflict checks' },
  excel: { title: 'Excel Timetable', subtitle: 'Import, map, validate & export .xlsx / .xls / .csv timetables' },
  habits: { title: 'Goals & Habits', subtitle: 'Milestone goals & daily habit streaks' },
  'time-tracker': { title: 'Time Tracker', subtitle: 'Live activity timer & focus summaries' },
  analytics: { title: 'Analytics', subtitle: 'Real-data productivity, category & focus insights' },
  'my-day': { title: 'My Day', subtitle: 'Focus on what matters today' },
  events: { title: 'Events', subtitle: 'Important milestones, hackathons & gatherings' },
  projects: { title: 'Projects', subtitle: 'Multi-step initiatives & progress tracking' },
  notes: { title: 'Notes & Ideas', subtitle: 'Quick thoughts, research & study notes' },
  study: { title: 'Study Companion', subtitle: 'Subjects, topics, daily targets & study history' },
  settings: { title: 'Settings', subtitle: 'Google Sheets sync, Drive backups, themes & PWA' },
};

export const STUDY_SUBJECT_COLORS = [
  '#6366F1',
  '#0F766E',
  '#38BDF8',
  '#A78BFA',
  '#34D399',
  '#FBBF24',
  '#FB7185',
  '#F97316',
];

export const STUDY_SUBJECT_STATUSES = ['Active', 'Paused', 'Completed', 'Archived'];
export const STUDY_TOPIC_MASTERY = ['Not Started', 'Learning', 'Practicing', 'Mastered'];
export const STUDY_GOAL_PERIODS = ['daily', 'weekly'];
export const STUDY_SESSION_MODES = ['stopwatch', 'countdown', 'pomodoro', 'manual'];

export const DEFAULT_STUDY_SETTINGS = {
  id: 'study_settings',
  dailyTargetMinutes: 120,
  weeklyTargetMinutes: 840,
  focusDurationMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
  breakRemindersEnabled: true,
  autoLogToTimeTracker: false,
  soundEnabled: true,
};

export const ROUTE_DESTINATION_MAP = {
  overview: 'home',
  tasks: 'plan',
  'my-day': 'plan',
  calendar: 'plan',
  schedules: 'plan',
  'daily-planner': 'plan',
  'weekly-planner': 'plan',
  'monthly-planner': 'plan',
  timetable: 'plan',
  projects: 'plan',
  events: 'plan',
  notes: 'plan',
  study: 'study',
  habits: 'life',
  'yearly-goals': 'life',
  'time-tracker': 'life',
  analytics: 'insights',
  excel: 'insights',
  settings: 'settings',
};

export function getDestinationForRoute(route) {
  return ROUTE_DESTINATION_MAP[route] || 'home';
}

export function getMobileBottomDestForRoute(route) {
  const dest = getDestinationForRoute(route);
  if (dest === 'home') return 'home';
  if (dest === 'plan') return 'plan';
  if (dest === 'study') return 'study';
  return 'menu';
}
