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
  SETTINGS: 'settings',
  ACTIVITY_LOG: 'activity_log',
  SYNC_METADATA: 'sync_metadata',
};

export const SYNCABLE_COLLECTIONS = [
  COLLECTIONS.SCHEDULES,
  COLLECTIONS.TODOS,
  COLLECTIONS.EVENTS,
  COLLECTIONS.PROJECTS,
  COLLECTIONS.NOTES,
  COLLECTIONS.HABITS,
  COLLECTIONS.HABIT_LOGS,
  COLLECTIONS.SETTINGS,
  COLLECTIONS.ACTIVITY_LOG,
  COLLECTIONS.SYNC_METADATA,
];

/**
 * Exact 10 Google Sheets tabs inside "Personal PA Database".
 */
export const SHEET_TABS = {
  [COLLECTIONS.SCHEDULES]: 'Schedules',
  [COLLECTIONS.TODOS]: 'Todos',
  [COLLECTIONS.EVENTS]: 'Events',
  [COLLECTIONS.PROJECTS]: 'Projects',
  [COLLECTIONS.NOTES]: 'Notes',
  [COLLECTIONS.HABITS]: 'Habits',
  [COLLECTIONS.HABIT_LOGS]: 'Habit_Logs',
  [COLLECTIONS.SETTINGS]: 'Settings',
  [COLLECTIONS.ACTIVITY_LOG]: 'Activity_Log',
  [COLLECTIONS.SYNC_METADATA]: 'Sync_Metadata',
};

/**
 * Exact column headers for each Google Sheets tab (id is always column A).
 */
export const SHEET_COLUMNS = {
  [COLLECTIONS.SCHEDULES]: [
    'id', 'title', 'description', 'date', 'start_time', 'end_time',
    'category', 'priority', 'location', 'status', 'reminder_minutes',
    'created_at', 'updated_at', 'deleted_at',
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

export const SCHEDULE_STATUSES = ['Scheduled', 'In Progress', 'Completed', 'Cancelled'];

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
  { id: 'indigo', label: 'Indigo', hex: '#4f46e5' },
  { id: 'blue', label: 'Blue', hex: '#2563eb' },
  { id: 'emerald', label: 'Emerald', hex: '#059669' },
  { id: 'violet', label: 'Violet', hex: '#7c3aed' },
  { id: 'rose', label: 'Rose', hex: '#e11d48' },
  { id: 'amber', label: 'Amber', hex: '#d97706' },
];

export const DEFAULT_PREFERENCES = {
  id: 'user_preferences',
  title: 'Workspace Preferences',
  description: 'User preferences and appearance configuration',
  theme: 'system',
  accentColor: 'indigo',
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
  overview: { title: 'Overview', subtitle: 'Your productivity command center' },
  'my-day': { title: 'My Day', subtitle: 'Focus on what matters today' },
  calendar: { title: 'Calendar', subtitle: 'Unified schedules, events & deadlines' },
  schedules: { title: 'Schedules', subtitle: 'Time-blocked daily and weekly routines' },
  tasks: { title: 'Tasks', subtitle: 'Actionable to-dos and priorities' },
  events: { title: 'Events', subtitle: 'Important milestones, hackathons & gatherings' },
  projects: { title: 'Projects', subtitle: 'Multi-step initiatives & progress tracking' },
  notes: { title: 'Notes & Ideas', subtitle: 'Quick thoughts, research & study notes' },
  habits: { title: 'Habits', subtitle: 'Build consistency with daily streaks' },
  analytics: { title: 'Analytics', subtitle: 'Real-data productivity insights' },
  settings: { title: 'Settings', subtitle: 'Google Sheets sync, Drive backups & PWA' },
};
