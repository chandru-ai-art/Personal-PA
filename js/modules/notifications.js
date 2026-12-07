/**
 * Module 11: Notifications & Reminders (In-app + optional Browser Notifications).
 * Note: As a static webpage, reminders fire while the app tab is open.
 */
import { APP_CONFIG } from '../config.js';
import { COLLECTIONS } from '../utils/constants.js';
import { idb } from '../database/indexeddb.js';
import { storage } from '../database/storage-service.js';
import { el, generateId } from '../utils/helpers.js';
import { formatRelativeTime, nowIso, todayDateStr } from '../utils/dates.js';
import { expandScheduleOccurrences } from '../utils/recurrence.js';
import { createIcon } from '../ui/icons.js';
import { router } from '../router.js';
import { showToast } from '../ui/toast.js';

class NotificationService {
  constructor() {
    this.timer = null;
    this.firedKeys = new Set();
  }

  async init() {
    document.getElementById('notif-mark-all-btn')?.addEventListener('click', () => this.markAllRead());
    document.getElementById('notif-clear-btn')?.addEventListener('click', () => this.clearAll());

    await this.renderPanel();
    await this.checkDueReminders();

    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.checkDueReminders().catch((err) => console.warn('Reminder poll error:', err));
    }, APP_CONFIG.REMINDER_POLL_MS);
  }

  async requestBrowserPermission() {
    if (typeof Notification === 'undefined') {
      showToast({ title: 'Unsupported', message: 'Browser notifications are not supported here.', type: 'warning' });
      return 'denied';
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast({ title: 'Browser notifications enabled', type: 'success' });
    } else {
      showToast({ title: 'Permission not granted', message: 'In-app reminders will still work while the tab is open.', type: 'warning' });
    }
    return perm;
  }

  async pushNotification({ title, message, type = 'reminder', route = 'overview', dedupeKey = '' }) {
    if (dedupeKey) {
      if (this.firedKeys.has(dedupeKey)) return;
      const existing = await idb.getAll('notifications');
      if (existing.some((n) => n.dedupeKey === dedupeKey)) {
        this.firedKeys.add(dedupeKey);
        return;
      }
      this.firedKeys.add(dedupeKey);
    }

    const entry = {
      id: generateId('ntf'),
      title,
      message,
      type,
      route,
      dedupeKey,
      read: false,
      createdAt: nowIso(),
    };
    await idb.put('notifications', entry);
    await this.renderPanel();

    showToast({ title, message, type: 'info' });

    const prefs = await storage.getPreferences();
    if (
      prefs.browserNotificationsEnabled &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(title, { body: message, icon: './assets/icons/logo.svg' });
      } catch {
        // ignore browser notification errors
      }
    }
  }

  async checkDueReminders() {
    const prefs = await storage.getPreferences();
    if (!prefs.notificationsEnabled) return;

    const now = new Date();
    const today = todayDateStr();
    const [schedules, todos, events, habits, goals] = await Promise.all([
      storage.getAll(COLLECTIONS.SCHEDULES),
      storage.getAll(COLLECTIONS.TODOS),
      storage.getAll(COLLECTIONS.EVENTS),
      storage.getAll(COLLECTIONS.HABITS),
      storage.getAll(COLLECTIONS.GOALS),
    ]);

    const checkTrigger = async ({ id, date, time, reminderMinutes, title, route, kind }) => {
      if (!date || !time || reminderMinutes === 'none' || reminderMinutes === undefined) return;
      const offsetMin = Number(reminderMinutes);
      if (!Number.isFinite(offsetMin)) return;
      const [y, m, d] = date.split('-').map(Number);
      const [hh, mm] = time.split(':').map(Number);
      const targetMs = new Date(y, m - 1, d, hh, mm, 0).getTime() - offsetMin * 60000;
      const diffMs = now.getTime() - targetMs;
      if (diffMs >= 0 && diffMs <= 5 * 60 * 1000) {
        await this.pushNotification({
          title: `${kind} Reminder: ${title}`,
          message: `Scheduled at ${time} on ${date}`,
          type: kind.toLowerCase(),
          route,
          dedupeKey: `${kind}_${id}_${date}_${time}_${offsetMin}`,
        });
      }
    };

    const todayOccs = expandScheduleOccurrences(schedules, today, today);
    for (const s of todayOccs) {
      if (!s.completedOnDate && s.effectiveStatus !== 'Completed' && s.status !== 'Cancelled') {
        await checkTrigger({
          id: s.id,
          date: today,
          time: s.startTime,
          reminderMinutes: s.reminderMinutes,
          title: s.title,
          route: 'timetable',
          kind: 'Schedule',
        });
      }
    }

    for (const g of goals) {
      if (g.targetDate === today && g.status !== 'Completed') {
        await checkTrigger({
          id: g.id,
          date: today,
          time: '09:00',
          reminderMinutes: '0',
          title: `Goal Target Today: ${g.title}`,
          route: 'habits',
          kind: 'Goal',
        });
      }
    }

    for (const t of todos) {
      if (t.status !== 'completed' && t.dueDate === today && t.dueTime) {
        await checkTrigger({ id: t.id, date: t.dueDate, time: t.dueTime, reminderMinutes: prefs.defaultReminderMinutes || '15', title: t.title, route: 'tasks', kind: 'Task' });
      }
    }

    for (const ev of events) {
      if (ev.startDate === today && ev.startTime) {
        await checkTrigger({ id: ev.id, date: ev.startDate, time: ev.startTime, reminderMinutes: ev.reminderMinutes, title: ev.title, route: 'events', kind: 'Event' });
      }
    }

    for (const h of habits) {
      if (h.reminderTime && !(h.completions || []).includes(today)) {
        await checkTrigger({ id: h.id, date: today, time: h.reminderTime, reminderMinutes: '0', title: h.title, route: 'habits', kind: 'Habit' });
      }
    }
  }

  async markRead(id) {
    const item = await idb.get('notifications', id);
    if (item) {
      await idb.put('notifications', { ...item, read: true });
      await this.renderPanel();
    }
  }

  async markAllRead() {
    const all = await idb.getAll('notifications');
    for (const item of all) {
      if (!item.read) await idb.put('notifications', { ...item, read: true });
    }
    await this.renderPanel();
  }

  async clearAll() {
    await idb.clear('notifications');
    await this.renderPanel();
  }

  async renderPanel() {
    const listEl = document.getElementById('notifications-list');
    const dotEl = document.getElementById('notifications-dot');
    if (!listEl) return;

    const all = (await idb.getAll('notifications')).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const unread = all.filter((n) => !n.read).length;

    if (dotEl) {
      dotEl.textContent = String(unread);
      dotEl.hidden = unread === 0;
    }

    if (all.length === 0) {
      listEl.replaceChildren(
        el('div', { style: 'padding:24px;text-align:center;color:var(--text-muted);font-size:var(--text-xs);' }, [
          el('div', { textContent: 'No notifications yet.' }),
          el('div', { style: 'margin-top:4px;font-size:11px;', textContent: 'Enable reminders in Settings to receive alerts while the app is open.' }),
        ])
      );
      return;
    }

    listEl.replaceChildren(
      ...all.slice(0, 30).map((n) =>
        el('div', {
          className: `notif-item ${n.read ? '' : 'unread'}`,
          style: 'cursor:pointer;',
          onClick: async () => {
            await this.markRead(n.id);
            document.getElementById('notifications-panel').hidden = true;
            if (n.route) router.navigate(n.route);
          },
        }, [
          createIcon('bell', 15),
          el('div', { style: 'flex:1;min-width:0;' }, [
            el('div', { style: 'font-size:var(--text-xs);font-weight:600;', textContent: n.title }),
            n.message ? el('div', { style: 'font-size:11px;color:var(--text-secondary);margin-top:2px;', textContent: n.message }) : null,
            el('div', { style: 'font-size:10px;color:var(--text-muted);margin-top:4px;', textContent: formatRelativeTime(n.createdAt) }),
          ]),
        ])
      )
    );
  }
}

export const notificationService = new NotificationService();
