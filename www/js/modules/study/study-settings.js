/**
 * Study Companion — Study Settings View
 */
import { studyService } from '../../services/study-service.js';
import { extensionBridge } from '../../services/extension-bridge.js';
import { isNativePlatform } from '../../platform/native-bridge.js';
import { el } from '../../utils/helpers.js';
import { formField } from '../../ui/components.js';
import { confirmDialog } from '../../ui/dialogs.js';
import { showToast } from '../../ui/toast.js';

export function validateStudySettingsInput(values = {}) {
  const rules = [
    ['dailyTargetMinutes', 'Daily target', 10, 1440],
    ['weeklyTargetMinutes', 'Weekly target', 30, 10080],
    ['focusDurationMinutes', 'Focus duration', 5, 180],
    ['shortBreakMinutes', 'Short break', 1, 60],
    ['longBreakMinutes', 'Long break', 5, 90],
    ['sessionsBeforeLongBreak', 'Sessions before long break', 1, 10],
  ];
  for (const [key, label, min, max] of rules) {
    const raw = values[key];
    const num = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
    if (!Number.isFinite(num) || num < min || num > max) {
      return { valid: false, error: `${label} must be between ${min} and ${max}.` };
    }
  }
  return { valid: true, error: '' };
}

export function renderStudySettingsView(container, data, rerender) {
  const { settings } = data;

  const dailyInput = el('input', {
    className: 'form-control',
    id: 'ss-daily-target',
    type: 'number',
    min: '10',
    max: '1440',
    value: String(settings.dailyTargetMinutes),
  });
  const weeklyInput = el('input', {
    className: 'form-control',
    id: 'ss-weekly-target',
    type: 'number',
    min: '30',
    max: '10080',
    value: String(settings.weeklyTargetMinutes),
  });
  const focusInput = el('input', {
    className: 'form-control',
    id: 'ss-focus-mins',
    type: 'number',
    min: '5',
    max: '180',
    value: String(settings.focusDurationMinutes),
  });
  const shortBreakInput = el('input', {
    className: 'form-control',
    id: 'ss-short-break',
    type: 'number',
    min: '1',
    max: '60',
    value: String(settings.shortBreakMinutes),
  });
  const longBreakInput = el('input', {
    className: 'form-control',
    id: 'ss-long-break',
    type: 'number',
    min: '5',
    max: '90',
    value: String(settings.longBreakMinutes),
  });
  const cycleInput = el('input', {
    className: 'form-control',
    id: 'ss-cycle-count',
    type: 'number',
    min: '1',
    max: '10',
    value: String(settings.sessionsBeforeLongBreak),
  });

  const makeToggle = (id, label, hint, checked) => {
    const input = el('input', { id, type: 'checkbox', checked });
    return el('label', { className: 'study-toggle-row', for: id }, [
      el('div', {}, [
        el('div', { className: 'study-toggle-title', textContent: label }),
        el('div', { className: 'study-toggle-hint', textContent: hint }),
      ]),
      input,
    ]);
  };

  const breakToggle = makeToggle(
    'ss-break-reminders',
    'Break Reminders',
    'Notify when a focus block ends and it is time to take a break.',
    settings.breakRemindersEnabled !== false
  );
  const mirrorToggle = makeToggle(
    'ss-auto-time-tracker',
    'Mirror Sessions to Time Tracker',
    'Also record completed study sessions in the main Time_Logs collection.',
    Boolean(settings.autoLogToTimeTracker)
  );
  const soundToggle = makeToggle(
    'ss-sound-enabled',
    'Completion Sound',
    'Play a gentle chime when a countdown or focus session finishes.',
    settings.soundEnabled !== false
  );

  const errorBox = el('div', { className: 'form-error', style: 'margin-top:12px;', hidden: true });

  const form = el('form', { className: 'card study-panel', novalidate: true }, [
    el('div', { className: 'study-panel-header' }, [
      el('div', {}, [
        el('h3', { textContent: 'Study Companion Settings' }),
        el('p', { className: 'study-muted-sub', textContent: 'Configure daily targets, Pomodoro intervals, and integration behavior.' }),
      ]),
    ]),
    el('div', { className: 'form-grid' }, [
      formField({ label: 'Daily Target (minutes)', id: 'ss-daily-target', inputEl: dailyInput }),
      formField({ label: 'Weekly Target (minutes)', id: 'ss-weekly-target', inputEl: weeklyInput }),
      formField({ label: 'Default Focus Block (minutes)', id: 'ss-focus-mins', inputEl: focusInput }),
      formField({ label: 'Short Break (minutes)', id: 'ss-short-break', inputEl: shortBreakInput }),
      formField({ label: 'Long Break (minutes)', id: 'ss-long-break', inputEl: longBreakInput }),
      formField({ label: 'Sessions Before Long Break', id: 'ss-cycle-count', inputEl: cycleInput }),
    ]),
    el('div', { className: 'study-toggles-list' }, [breakToggle, mirrorToggle, soundToggle]),
    errorBox,
    el('div', { className: 'study-settings-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-ghost',
        textContent: 'Reset Defaults',
        onClick: async () => {
          const ok = await confirmDialog({
            title: 'Reset Study Settings?',
            message: 'Restore default daily targets and Pomodoro intervals?',
            confirmLabel: 'Reset',
          });
          if (!ok) return;
          try {
            await studyService.resetStudySettings();
            showToast({ title: 'Study settings reset', type: 'info' });
            rerender();
          } catch (err) {
            showToast({ title: 'Reset failed', message: err.message, type: 'error' });
          }
        },
      }),
      el('button', {
        type: 'submit',
        className: 'btn btn-primary',
        textContent: 'Save Study Settings',
      }),
    ]),
  ]);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    const rawValues = {
      dailyTargetMinutes: dailyInput.value.trim(),
      weeklyTargetMinutes: weeklyInput.value.trim(),
      focusDurationMinutes: focusInput.value.trim(),
      shortBreakMinutes: shortBreakInput.value.trim(),
      longBreakMinutes: longBreakInput.value.trim(),
      sessionsBeforeLongBreak: cycleInput.value.trim(),
    };
    const check = validateStudySettingsInput(rawValues);
    if (!check.valid) {
      errorBox.textContent = check.error;
      errorBox.hidden = false;
      showToast({ title: 'Invalid study settings', message: check.error, type: 'error' });
      return;
    }
    try {
      await studyService.updateStudySettings({
        dailyTargetMinutes: Number(rawValues.dailyTargetMinutes),
        weeklyTargetMinutes: Number(rawValues.weeklyTargetMinutes),
        focusDurationMinutes: Number(rawValues.focusDurationMinutes),
        shortBreakMinutes: Number(rawValues.shortBreakMinutes),
        longBreakMinutes: Number(rawValues.longBreakMinutes),
        sessionsBeforeLongBreak: Number(rawValues.sessionsBeforeLongBreak),
        breakRemindersEnabled: breakToggle.querySelector('input').checked,
        autoLogToTimeTracker: mirrorToggle.querySelector('input').checked,
        soundEnabled: soundToggle.querySelector('input').checked,
      });
      showToast({ title: 'Study settings saved', type: 'success' });
      rerender();
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
      showToast({ title: 'Save failed', message: err.message, type: 'error' });
    }
  });

  const extCard = el('section', { className: 'card study-panel' }, [
    el('div', { className: 'study-panel-header' }, [
      el('div', {}, [
        el('h3', { textContent: 'Chrome Study Extension Bridge' }),
        el('p', {
          className: 'study-muted-sub',
          textContent: isNativePlatform()
            ? 'Browser extension sync is available on desktop Chrome.'
            : extensionBridge.connected
              ? `Connected (v${extensionBridge.extensionVersion || '3.0.0'})${extensionBridge.lastSyncedAt ? ` · Last synced ${extensionBridge.lastSyncedAt.slice(11, 19)}` : ''}`
              : 'Extension not detected on this page. Load the unpacked extension from the /extension folder in chrome://extensions.',
        }),
      ]),
      !isNativePlatform()
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            textContent: 'Sync Extension Now',
            onClick: async () => {
              try {
                extensionBridge.requestSync();
                await extensionBridge.pushSubjectsToExtension();
                if (extensionBridge.connected) {
                  showToast({ title: 'Extension sync requested', type: 'success' });
                } else {
                  showToast({
                    title: 'Extension not detected',
                    message: 'Load the unpacked /extension in Chrome and refresh if already installed.',
                    type: 'warning',
                  });
                }
              } catch (err) {
                showToast({ title: 'Extension sync failed', message: err.message, type: 'error' });
              }
            },
          })
        : null,
    ].filter(Boolean)),
  ]);

  container.replaceChildren(form, extCard);
}
