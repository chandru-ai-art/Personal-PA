/**
 * Study Companion — Daily Target & Study Goals Manager
 */
import { COLLECTIONS, STUDY_GOAL_PERIODS } from '../../utils/constants.js';
import { storage } from '../../database/storage-service.js';
import { studyService } from '../../services/study-service.js';
import { el } from '../../utils/helpers.js';
import { formatDateDisplay } from '../../utils/dates.js';
import { createIcon } from '../../ui/icons.js';
import { buildSelect, emptyState, formField } from '../../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../../ui/dialogs.js';
import { showToast } from '../../ui/toast.js';

export function validateStudyGoalInput(payload) {
  const title = String(payload?.title || '').trim();
  if (!title) {
    return { valid: false, error: 'Goal title is required.' };
  }
  const targetMinutes = Number(payload?.targetMinutes);
  if (!Number.isFinite(targetMinutes) || targetMinutes < 10 || targetMinutes > 10080) {
    return { valid: false, error: 'Target minutes must be between 10 and 10,080.' };
  }
  return { valid: true, error: '' };
}

export function validateDailyTargetMinutes(value) {
  const raw = String(value ?? '').trim();
  const mins = raw === '' ? NaN : Number(raw);
  if (!Number.isFinite(mins) || mins < 10 || mins > 1440) {
    return { valid: false, error: 'Daily study target must be between 10 and 1,440 minutes.' };
  }
  return { valid: true, minutes: Math.round(mins), error: '' };
}

export async function openStudyGoalModal(existing = null, { subjects = [], onSaved = null } = {}) {
  const titleInput = el('input', {
    className: 'form-control',
    id: 'study-goal-title',
    type: 'text',
    value: existing?.title || '',
    placeholder: 'e.g., 2 hours daily Algorithms practice',
    required: true,
  });
  const subjSelect = buildSelect(
    'study-goal-subj',
    [{ value: '', label: 'All Subjects' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    existing?.subjectId || ''
  );
  const periodSelect = buildSelect(
    'study-goal-period',
    STUDY_GOAL_PERIODS.map((p) => ({ value: p, label: p === 'daily' ? 'Daily' : 'Weekly' })),
    existing?.period || 'daily'
  );
  const targetInput = el('input', {
    className: 'form-control',
    id: 'study-goal-target',
    type: 'number',
    min: '10',
    max: '10080',
    value: String(existing?.targetMinutes ?? 120),
  });
  const statusSelect = buildSelect('study-goal-status', ['Active', 'Paused', 'Completed'], existing?.status || 'Active');
  const descInput = el('textarea', {
    className: 'form-textarea',
    id: 'study-goal-desc',
    placeholder: 'Optional milestone notes...',
  });
  descInput.value = existing?.description || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', novalidate: true }, [
    formField({ label: 'Goal Title *', id: 'study-goal-title', inputEl: titleInput, full: true }),
    formField({ label: 'Subject (Optional)', id: 'study-goal-subj', inputEl: subjSelect }),
    formField({ label: 'Period', id: 'study-goal-period', inputEl: periodSelect }),
    formField({ label: 'Target Minutes *', id: 'study-goal-target', inputEl: targetInput }),
    formField({ label: 'Status', id: 'study-goal-status', inputEl: statusSelect }),
    formField({ label: 'Notes', id: 'study-goal-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const submitBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    textContent: existing ? 'Save Goal' : 'Create Goal',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        const rawTarget = targetInput.value.trim();
        const payload = {
          title: titleInput.value.trim(),
          subjectId: subjSelect.value,
          period: periodSelect.value,
          targetMinutes: rawTarget === '' ? NaN : Number(rawTarget),
          currentMinutes: existing?.currentMinutes || 0,
          streakDays: existing?.streakDays || 0,
          status: statusSelect.value,
          description: descInput.value,
        };
        const check = validateStudyGoalInput(payload);
        if (!check.valid) {
          errorBox.textContent = check.error;
          errorBox.hidden = false;
          return;
        }
        if (existing) {
          await storage.update(COLLECTIONS.STUDY_GOALS, existing.id, payload);
          showToast({ title: 'Study goal updated', message: payload.title, type: 'success' });
        } else {
          await storage.create(COLLECTIONS.STUDY_GOALS, payload);
          showToast({ title: 'Study goal created', message: payload.title, type: 'success' });
        }
        closeDialog();
        if (onSaved) onSaved();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    },
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitBtn.click();
  });

  openModal({
    title: existing ? 'Edit Study Goal' : 'New Study Goal',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel', onClick: closeDialog }),
      submitBtn,
    ],
  });
}

export function renderGoalsView(container, data, rerender) {
  const { settings, dailyProgress, last7Days, goals, subjects } = data;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  // Daily Target Quick-Adjust Card
  const targetInput = el('input', {
    className: 'form-control study-target-input',
    id: 'daily-target-minutes-input',
    type: 'number',
    min: '10',
    max: '1440',
    value: String(settings.dailyTargetMinutes),
    'aria-label': 'Daily study target in minutes',
  });
  const saveTargetBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary btn-sm',
    textContent: 'Update Target',
    onClick: async () => {
      const check = validateDailyTargetMinutes(targetInput.value);
      if (!check.valid) {
        showToast({ title: 'Invalid target', message: check.error, type: 'error' });
        targetInput.focus();
        return;
      }
      try {
        const updated = await studyService.updateStudySettings({ dailyTargetMinutes: check.minutes });
        showToast({ title: 'Daily target updated', message: `${updated.dailyTargetMinutes} minutes/day`, type: 'success' });
        rerender();
      } catch (err) {
        showToast({ title: 'Update failed', message: err.message, type: 'error' });
      }
    },
  });

  const presets = [60, 120, 180, 240].map((mins) =>
    el('button', {
      type: 'button',
      className: `btn btn-ghost btn-sm${Number(settings.dailyTargetMinutes) === mins ? ' active' : ''}`,
      textContent: `${mins / 60}h`,
      onClick: async () => {
        try {
          const updated = await studyService.updateStudySettings({ dailyTargetMinutes: mins });
          showToast({ title: 'Daily target updated', message: `${updated.dailyTargetMinutes} minutes/day`, type: 'success' });
          rerender();
        } catch (err) {
          showToast({ title: 'Update failed', message: err.message, type: 'error' });
        }
      },
    })
  );

  const weekStrip = el('div', { className: 'study-week-strip' }, last7Days.map((day) =>
    el('div', { className: `study-day-pill${day.met ? ' met' : ''}` }, [
      el('span', { className: 'study-day-label', textContent: formatDateDisplay(day.date, 'YYYY-MM-DD').slice(5) }),
      el('div', { className: 'study-day-bar-wrap' }, [
        el('div', { className: 'study-day-bar-fill', style: `height:${Math.max(6, day.percent)}%` }),
      ]),
      el('span', { className: 'study-day-mins', textContent: `${day.completedMinutes}m` }),
    ])
  ));

  const dailyTargetCard = el('section', { className: 'card study-panel' }, [
    el('div', { className: 'study-panel-header' }, [
      el('div', {}, [
        el('h3', { textContent: 'Daily Study Target' }),
        el('p', {
          className: 'study-muted-sub',
          textContent: `${dailyProgress.completedMinutes} of ${dailyProgress.targetMinutes} min completed today (${dailyProgress.percent}%)`,
        }),
      ]),
      el('div', { className: 'study-target-controls' }, [...presets, targetInput, saveTargetBtn]),
    ]),
    el('div', { className: 'study-progress-track study-progress-lg' }, [
      el('div', { className: 'study-progress-fill', style: `width:${dailyProgress.percent}%` }),
    ]),
    weekStrip,
  ]);

  // Goals List
  const goalsHeader = el('div', { className: 'study-section-toolbar' }, [
    el('div', { className: 'study-section-heading' }, [
      el('h3', { textContent: `Study Goals (${goals.length})` }),
      el('p', { textContent: 'Set subject-specific or overall daily and weekly study commitments.' }),
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      onClick: () => openStudyGoalModal(null, { subjects, onSaved: rerender }),
    }, [createIcon('plus', 14), document.createTextNode(' New Study Goal')]),
  ]);

  const goalsList = el('div', { className: 'study-goals-grid' });
  if (goals.length === 0) {
    goalsList.appendChild(
      emptyState({
        icon: 'target',
        title: 'No custom study goals yet',
        description: 'Create daily or weekly goals linked to specific subjects or overall study time.',
        actionLabel: 'Create Goal',
        onAction: () => openStudyGoalModal(null, { subjects, onSaved: rerender }),
      })
    );
  } else {
    for (const g of goals) {
      const subj = g.subjectId ? subjectMap.get(g.subjectId) : null;
      const statusBadgeClass = g.status === 'Completed' ? 'badge-success' : g.status === 'Paused' ? 'badge-warning' : 'badge-accent';
      const card = el('article', { className: 'card study-goal-card' }, [
        el('div', { className: 'study-subject-card-top' }, [
          el('div', {}, [
            el('h4', { className: 'record-title', textContent: g.title }),
            el('div', { className: 'record-meta' }, [
              el('span', { className: 'badge badge-info', textContent: g.period === 'weekly' ? 'Weekly' : 'Daily' }),
              el('span', { className: `badge ${statusBadgeClass}`, textContent: g.status || 'Active' }),
              subj ? el('span', { className: 'badge badge-neutral', textContent: subj.title }) : null,
              el('span', { textContent: `${g.computedMinutes} / ${g.targetMinutes} min (${g.progressPercent}%)` }),
            ].filter(Boolean)),
          ]),
          el('div', { className: 'record-actions' }, [
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Edit ${g.title}`,
              onClick: () => openStudyGoalModal(g, { subjects, onSaved: rerender }),
            }, [createIcon('edit', 14)]),
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Delete ${g.title}`,
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Delete Study Goal?',
                  message: `Delete "${g.title}"?`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (!ok) return;
                try {
                  await storage.remove(COLLECTIONS.STUDY_GOALS, g.id);
                  showToast({ title: 'Study goal deleted', message: g.title, type: 'info' });
                  rerender();
                } catch (err) {
                  showToast({ title: 'Delete failed', message: err.message, type: 'error' });
                }
              },
            }, [createIcon('trash', 14)]),
          ]),
        ]),
        el('div', { className: 'study-progress-track' }, [
          el('div', {
            className: 'study-progress-fill',
            style: `width:${g.progressPercent}%;${subj ? `background:${subj.color}` : ''}`,
          }),
        ]),
      ]);
      goalsList.appendChild(card);
    }
  }

  container.replaceChildren(dailyTargetCard, goalsHeader, goalsList);
}
