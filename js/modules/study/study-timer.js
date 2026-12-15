/**
 * Study Companion — Study Timer & Focus Engine Widget
 * - Supports Stopwatch, Countdown, and Focus/Pomodoro modes
 * - Updates live display via timestamp metrics without recreating focused DOM controls
 * - Provides Manual Time Correction modal on stop
 */
import { studyTimerEngine, getTimerMetrics } from '../../services/study-timer-engine.js';
import { formatDurationHms, formatDurationShort } from '../time-tracker.js';
import { el } from '../../utils/helpers.js';
import { createIcon } from '../../ui/icons.js';
import { buildSelect, formField } from '../../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../../ui/dialogs.js';
import { showToast } from '../../ui/toast.js';

const configState = {
  mode: 'pomodoro', // stopwatch | countdown | pomodoro
  subjectId: '',
  topicId: '',
  title: '',
  countdownMinutes: 25,
  focusMinutes: null,
  shortBreakMinutes: null,
  longBreakMinutes: null,
  cycles: null,
};

export function validateTimerSetupConfig(cfg = {}) {
  const mode = cfg.mode || 'pomodoro';
  if (mode === 'countdown') {
    const cd = Number(cfg.countdownMinutes);
    if (!Number.isFinite(cd) || cd < 1 || cd > 720) {
      return { valid: false, error: 'Countdown duration must be between 1 and 720 minutes.' };
    }
  } else if (mode === 'pomodoro') {
    const focus = Number(cfg.focusMinutes);
    const shortB = Number(cfg.shortBreakMinutes);
    const longB = Number(cfg.longBreakMinutes);
    const cycles = Number(cfg.cycles);
    if (!Number.isFinite(focus) || focus < 5 || focus > 180) {
      return { valid: false, error: 'Focus block must be between 5 and 180 minutes.' };
    }
    if (!Number.isFinite(shortB) || shortB < 1 || shortB > 60) {
      return { valid: false, error: 'Short break must be between 1 and 60 minutes.' };
    }
    if (!Number.isFinite(longB) || longB < 5 || longB > 90) {
      return { valid: false, error: 'Long break must be between 5 and 90 minutes.' };
    }
    if (!Number.isFinite(cycles) || cycles < 1 || cycles > 10) {
      return { valid: false, error: 'Cycles before long break must be between 1 and 10.' };
    }
  }
  return { valid: true, error: '' };
}

function openTimerContextModal(timer, { subjects, topics, onUpdated }) {
  const titleInput = el('input', {
    className: 'form-control',
    id: 'timer-ctx-title',
    type: 'text',
    value: timer.title || 'Study Focus Session',
    required: true,
  });
  const subjSelect = buildSelect(
    'timer-ctx-subj',
    [{ value: '', label: 'General Study' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    timer.subjectId || ''
  );
  const topicSelect = el('select', { className: 'form-select', id: 'timer-ctx-topic' });
  const fillTopics = (sid, selected) => {
    const list = sid ? topics.filter((t) => t.subjectId === sid) : topics;
    topicSelect.replaceChildren(
      el('option', { value: '', textContent: 'No specific topic' }),
      ...list.map((t) => el('option', { value: t.id, textContent: t.title }))
    );
    topicSelect.value = list.some((t) => t.id === selected) ? selected : '';
  };
  fillTopics(subjSelect.value, timer.topicId || '');
  subjSelect.addEventListener('change', () => fillTopics(subjSelect.value, ''));

  const notesInput = el('textarea', {
    className: 'form-textarea',
    id: 'timer-ctx-notes',
    placeholder: 'Session notes...',
  });
  notesInput.value = timer.notes || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', novalidate: true }, [
    formField({ label: 'Session Title *', id: 'timer-ctx-title', inputEl: titleInput, full: true }),
    formField({ label: 'Subject', id: 'timer-ctx-subj', inputEl: subjSelect }),
    formField({ label: 'Topic', id: 'timer-ctx-topic', inputEl: topicSelect }),
    formField({ label: 'Notes', id: 'timer-ctx-notes', inputEl: notesInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const saveBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    textContent: 'Save Details',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        const nextTitle = titleInput.value.trim();
        if (!nextTitle) {
          errorBox.textContent = 'Session title is required.';
          errorBox.hidden = false;
          return;
        }
        await studyTimerEngine.updateContext({
          title: nextTitle,
          subjectId: subjSelect.value,
          topicId: topicSelect.value,
          notes: notesInput.value,
        });
        closeDialog();
        showToast({ title: 'Session details updated', type: 'success' });
        if (onUpdated) onUpdated();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    },
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    saveBtn.click();
  });

  openModal({
    title: 'Edit Active Session Details',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel', onClick: closeDialog }),
      saveBtn,
    ],
  });
}

function openManualCorrectionModal(timer, { subjects, topics, onSaved }) {
  const metrics = getTimerMetrics(timer, Date.now());
  const defaultMins = Math.max(1, Math.round(metrics.currentBlockProductiveSeconds / 60));

  const titleInput = el('input', {
    className: 'form-control',
    id: 'timer-corr-title',
    type: 'text',
    value: timer.title || 'Study Session',
  });
  const subjSelect = buildSelect(
    'timer-corr-subj',
    [{ value: '', label: 'General / Unassigned' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    timer.subjectId || ''
  );
  const topicSelect = el('select', { className: 'form-select', id: 'timer-corr-topic' });
  const fillTopics = (sid, selected) => {
    const list = sid ? topics.filter((t) => t.subjectId === sid) : topics;
    topicSelect.replaceChildren(
      el('option', { value: '', textContent: 'None' }),
      ...list.map((t) => el('option', { value: t.id, textContent: t.title }))
    );
    topicSelect.value = selected || '';
  };
  fillTopics(subjSelect.value, timer.topicId || '');
  subjSelect.addEventListener('change', () => fillTopics(subjSelect.value, ''));

  const minsInput = el('input', {
    className: 'form-control',
    id: 'timer-corr-mins',
    type: 'number',
    min: '1',
    max: '1440',
    value: String(defaultMins),
  });
  const notesInput = el('textarea', {
    className: 'form-textarea',
    id: 'timer-corr-notes',
    placeholder: 'Optional session notes or reason for time adjustment...',
  });
  notesInput.value = timer.notes || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', novalidate: true }, [
    formField({ label: 'Session Title *', id: 'timer-corr-title', inputEl: titleInput, full: true }),
    formField({ label: 'Subject', id: 'timer-corr-subj', inputEl: subjSelect }),
    formField({ label: 'Topic', id: 'timer-corr-topic', inputEl: topicSelect }),
    formField({
      label: 'Corrected Productive Duration (minutes) *',
      id: 'timer-corr-mins',
      inputEl: minsInput,
      hint: `Tracked focus time: ${formatDurationHms(metrics.currentBlockProductiveSeconds)} (breaks excluded).`,
      full: true,
    }),
    formField({ label: 'Notes', id: 'timer-corr-notes', inputEl: notesInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const saveBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    textContent: 'Save Corrected Session',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        const cleanTitle = titleInput.value.trim();
        if (!cleanTitle) {
          errorBox.textContent = 'Session title is required.';
          errorBox.hidden = false;
          return;
        }
        const rawMins = minsInput.value.trim();
        const mins = rawMins === '' ? NaN : Number(rawMins);
        if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
          errorBox.textContent = 'Duration must be between 1 and 1,440 minutes.';
          errorBox.hidden = false;
          return;
        }
        const saved = await studyTimerEngine.stopAndSave({
          title: cleanTitle,
          subjectId: subjSelect.value,
          topicId: topicSelect.value,
          durationSeconds: Math.round(mins * 60),
          notes: notesInput.value,
        });
        closeDialog();
        if (saved) {
          showToast({
            title: 'Session saved',
            message: `${saved.title} (${formatDurationShort(saved.durationSeconds)})`,
            type: 'success',
          });
        }
        if (onSaved) onSaved();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    },
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    saveBtn.click();
  });

  openModal({
    title: 'Stop & Adjust Study Session',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Back to Timer', onClick: closeDialog }),
      saveBtn,
    ],
  });
}

export function renderStudyTimerWidget(host, data, { onSessionSaved } = {}) {
  const { subjects, topics, settings } = data;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const topicMap = new Map(topics.map((t) => [t.id, t]));

  const focusDefault = configState.focusMinutes ?? settings.focusDurationMinutes ?? 25;
  const shortDefault = configState.shortBreakMinutes ?? settings.shortBreakMinutes ?? 5;
  const longDefault = configState.longBreakMinutes ?? settings.longBreakMinutes ?? 15;
  const cyclesDefault = configState.cycles ?? settings.sessionsBeforeLongBreak ?? 4;

  let cleanupListener = null;

  const mount = async () => {
    if (cleanupListener) {
      cleanupListener();
      cleanupListener = null;
    }

    const activeTimer = await studyTimerEngine.getActiveTimer();

    if (!activeTimer) {
      renderSetupState();
    } else {
      renderRunningState(activeTimer);
    }
  };

  function renderSetupState() {
    const modes = [
      { id: 'pomodoro', label: 'Focus / Pomodoro', desc: 'Focus blocks + separate breaks' },
      { id: 'countdown', label: 'Countdown', desc: 'Fixed target duration' },
      { id: 'stopwatch', label: 'Stopwatch', desc: 'Open-ended count up' },
    ];

    const modePills = el('div', { className: 'study-timer-modes', role: 'radiogroup', 'aria-label': 'Timer mode' }, modes.map((m) =>
      el('button', {
        type: 'button',
        role: 'radio',
        'aria-checked': String(configState.mode === m.id),
        className: `study-mode-pill${configState.mode === m.id ? ' active' : ''}`,
        onClick: () => {
          configState.mode = m.id;
          renderSetupState();
        },
      }, [
        el('span', { className: 'study-mode-label', textContent: m.label }),
        el('span', { className: 'study-mode-desc', textContent: m.desc }),
      ])
    ));

    const titleInput = el('input', {
      className: 'form-control',
      id: 'st-setup-title',
      type: 'text',
      value: configState.title,
      placeholder: 'What are you studying? (optional)',
    });
    titleInput.addEventListener('input', () => { configState.title = titleInput.value; });

    const subjSelect = buildSelect(
      'st-setup-subj',
      [{ value: '', label: 'General Study' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
      configState.subjectId
    );
    const topicSelect = el('select', { className: 'form-select', id: 'st-setup-topic' });
    const populateTopics = (sid) => {
      const list = sid ? topics.filter((t) => t.subjectId === sid) : topics;
      topicSelect.replaceChildren(
        el('option', { value: '', textContent: 'No specific topic' }),
        ...list.map((t) => el('option', { value: t.id, textContent: t.title }))
      );
      topicSelect.value = list.some((t) => t.id === configState.topicId) ? configState.topicId : '';
      configState.topicId = topicSelect.value;
    };
    populateTopics(configState.subjectId);
    subjSelect.addEventListener('change', () => {
      configState.subjectId = subjSelect.value;
      populateTopics(subjSelect.value);
    });
    topicSelect.addEventListener('change', () => {
      configState.topicId = topicSelect.value;
    });

    const setupErrorBox = el('div', { className: 'form-error', hidden: true });
    let cdInput = null;
    let fIn = null;
    let sIn = null;
    let lIn = null;
    let cIn = null;

    const durationFields = el('div', { className: 'study-timer-config-row' });
    if (configState.mode === 'countdown') {
      cdInput = el('input', {
        className: 'form-control study-target-input',
        id: 'st-cd-mins',
        type: 'number',
        min: '1',
        max: '720',
        value: String(configState.countdownMinutes),
        'aria-label': 'Countdown minutes',
      });
      cdInput.addEventListener('input', () => {
        const raw = cdInput.value.trim();
        configState.countdownMinutes = raw === '' ? NaN : Number(raw);
      });
      const presets = [15, 25, 45, 60, 90].map((m) =>
        el('button', {
          type: 'button',
          className: `btn btn-ghost btn-sm${Number(configState.countdownMinutes) === m ? ' active' : ''}`,
          textContent: `${m}m`,
          onClick: () => {
            configState.countdownMinutes = m;
            cdInput.value = String(m);
            renderSetupState();
          },
        })
      );
      durationFields.append(
        el('label', { className: 'form-label', for: 'st-cd-mins', textContent: 'Duration (min):' }),
        cdInput,
        ...presets
      );
    } else if (configState.mode === 'pomodoro') {
      fIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-focus', type: 'number', min: '5', max: '180', value: String(focusDefault) });
      sIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-short', type: 'number', min: '1', max: '60', value: String(shortDefault) });
      lIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-long', type: 'number', min: '5', max: '90', value: String(longDefault) });
      cIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-cycles', type: 'number', min: '1', max: '10', value: String(cyclesDefault) });
      fIn.addEventListener('input', () => { configState.focusMinutes = fIn.value.trim() === '' ? NaN : Number(fIn.value); });
      sIn.addEventListener('input', () => { configState.shortBreakMinutes = sIn.value.trim() === '' ? NaN : Number(sIn.value); });
      lIn.addEventListener('input', () => { configState.longBreakMinutes = lIn.value.trim() === '' ? NaN : Number(lIn.value); });
      cIn.addEventListener('input', () => { configState.cycles = cIn.value.trim() === '' ? NaN : Number(cIn.value); });
      durationFields.append(
        el('div', { className: 'study-inline-field' }, [el('label', { for: 'st-pomo-focus', textContent: 'Focus (m)' }), fIn]),
        el('div', { className: 'study-inline-field' }, [el('label', { for: 'st-pomo-short', textContent: 'Short Break (m)' }), sIn]),
        el('div', { className: 'study-inline-field' }, [el('label', { for: 'st-pomo-long', textContent: 'Long Break (m)' }), lIn]),
        el('div', { className: 'study-inline-field' }, [el('label', { for: 'st-pomo-cycles', textContent: 'Cycles' }), cIn])
      );
    } else {
      durationFields.append(
        el('span', { className: 'study-muted-sub', textContent: 'Stopwatch counts up accurately from 00:00:00 using system timestamps.' })
      );
    }

    const startBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: async () => {
        setupErrorBox.hidden = true;
        const cdMins = cdInput ? (cdInput.value.trim() === '' ? NaN : Number(cdInput.value)) : Number(configState.countdownMinutes);
        const fMins = fIn ? (fIn.value.trim() === '' ? NaN : Number(fIn.value)) : Number(configState.focusMinutes ?? focusDefault);
        const sMins = sIn ? (sIn.value.trim() === '' ? NaN : Number(sIn.value)) : Number(configState.shortBreakMinutes ?? shortDefault);
        const lMins = lIn ? (lIn.value.trim() === '' ? NaN : Number(lIn.value)) : Number(configState.longBreakMinutes ?? longDefault);
        const cyc = cIn ? (cIn.value.trim() === '' ? NaN : Number(cIn.value)) : Number(configState.cycles ?? cyclesDefault);

        const check = validateTimerSetupConfig({
          mode: configState.mode,
          countdownMinutes: cdMins,
          focusMinutes: fMins,
          shortBreakMinutes: sMins,
          longBreakMinutes: lMins,
          cycles: cyc,
        });
        if (!check.valid) {
          setupErrorBox.textContent = check.error;
          setupErrorBox.hidden = false;
          return;
        }

        const subj = subjectMap.get(configState.subjectId);
        const topic = topicMap.get(configState.topicId);
        const autoTitle = configState.title.trim() || topic?.title || subj?.title || 'Study Focus Session';
        try {
          await studyTimerEngine.start({
            mode: configState.mode,
            title: autoTitle,
            subjectId: configState.subjectId,
            topicId: configState.topicId,
            targetSeconds: Math.round(cdMins) * 60,
            focusSeconds: Math.round(fMins) * 60,
            shortBreakSeconds: Math.round(sMins) * 60,
            longBreakSeconds: Math.round(lMins) * 60,
            sessionsBeforeLongBreak: Math.round(cyc),
          });
          showToast({ title: 'Study timer started', message: autoTitle, type: 'success' });
          if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.Haptics?.impact) {
            window.Capacitor.Plugins.Haptics.impact({ style: 'MEDIUM' }).catch(() => {});
          }
          mount();
        } catch (err) {
          setupErrorBox.textContent = err.message;
          setupErrorBox.hidden = false;
          showToast({ title: 'Could not start timer', message: err.message, type: 'error' });
        }
      },
    }, [createIcon('play', 15), document.createTextNode(' Start Session')]);

    const card = el('section', { className: 'card study-panel study-timer-card' }, [
      el('div', { className: 'study-panel-header' }, [
        el('div', {}, [
          el('h3', { textContent: 'Focus & Study Timer' }),
          el('p', { className: 'study-muted-sub', textContent: 'Timestamp-accurate timer with automatic restart recovery & separate break tracking.' }),
        ]),
      ]),
      modePills,
      el('div', { className: 'form-grid study-timer-form-grid' }, [
        formField({ label: 'Session Title', id: 'st-setup-title', inputEl: titleInput }),
        formField({ label: 'Subject', id: 'st-setup-subj', inputEl: subjSelect }),
        formField({ label: 'Topic (Optional)', id: 'st-setup-topic', inputEl: topicSelect }),
      ]),
      durationFields,
      setupErrorBox,
      el('div', { className: 'study-timer-actions' }, [startBtn]),
    ]);

    host.replaceChildren(card);
  }

  function renderRunningState(timer) {
    const subj = subjectMap.get(timer.subjectId);
    const topic = topicMap.get(timer.topicId);

    const phaseLabelMap = {
      focus: timer.mode === 'pomodoro' ? `Focus Block #${timer.focusBlockIndex || 1}` : (timer.mode === 'countdown' ? 'Countdown Focus' : 'Stopwatch'),
      short_break: 'Short Break (Excluded from Study Time)',
      long_break: 'Long Break (Excluded from Study Time)',
    };

    const clockEl = el('div', { className: 'study-timer-clock', 'aria-live': 'off' });
    const statusBadge = el('span', { className: `badge ${timer.status === 'running' ? 'badge-info' : 'badge-warning'}`, 'aria-live': 'polite' });
    const phaseBadge = el('span', { className: `badge ${timer.phase === 'focus' ? 'badge-info' : 'badge-success'}`, textContent: phaseLabelMap[timer.phase] || 'Focus' });
    const progressFill = el('div', { className: 'study-progress-fill' });
    const prodValEl = el('strong', { className: 'study-stat-val' });
    const breakValEl = el('strong', { className: 'study-stat-val' });
    const pauseValEl = el('strong', { className: 'study-stat-val' });

    const updateLiveValues = (t) => {
      const m = getTimerMetrics(t, Date.now());
      const displaySec = t.mode === 'stopwatch'
        ? Math.floor(m.phaseElapsedMs / 1000)
        : Math.ceil(m.phaseRemainingMs / 1000);
      clockEl.textContent = formatDurationHms(displaySec);
      statusBadge.textContent = t.status === 'running' ? 'Running' : 'Paused';
      statusBadge.className = `badge ${t.status === 'running' ? 'badge-info' : 'badge-warning'}`;
      if (m.phaseTargetMs) {
        const pct = Math.min(100, Math.round((m.phaseElapsedMs / m.phaseTargetMs) * 100));
        progressFill.style.width = `${pct}%`;
      } else {
        progressFill.style.width = '100%';
      }
      prodValEl.textContent = formatDurationHms(m.totalProductiveSeconds);
      breakValEl.textContent = formatDurationHms(m.totalBreakSeconds);
      pauseValEl.textContent = formatDurationHms(m.totalPausedSeconds);
    };

    updateLiveValues(timer);

    const togglePauseBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      onClick: async () => {
        try {
          if (studyTimerEngine.timer?.status === 'running') {
            await studyTimerEngine.pause();
          } else {
            await studyTimerEngine.resume();
          }
          mount();
        } catch (err) {
          showToast({ title: 'Timer action failed', message: err.message, type: 'error' });
        }
      },
    }, [
      createIcon(timer.status === 'running' ? 'pause' : 'play', 15),
      document.createTextNode(timer.status === 'running' ? ' Pause' : ' Resume'),
    ]);

    const skipBreakBtn = timer.phase !== 'focus'
      ? el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          textContent: 'Skip Break -> Focus',
          onClick: async () => {
            try {
              await studyTimerEngine.skipBreak();
              mount();
            } catch (err) {
              showToast({ title: 'Could not skip break', message: err.message, type: 'error' });
            }
          },
        })
      : null;

    const stopSaveBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: async () => {
        try {
          const saved = await studyTimerEngine.stopAndSave();
          if (saved) {
            showToast({
              title: 'Study session saved',
              message: `${saved.title} (${formatDurationShort(saved.durationSeconds)})`,
              type: 'success',
            });
          } else {
            showToast({ title: 'Timer stopped', message: 'Completed focus blocks remain saved.', type: 'info' });
          }
          if (onSessionSaved) onSessionSaved();
          else mount();
        } catch (err) {
          showToast({ title: 'Could not save session', message: err.message, type: 'error' });
        }
      },
    }, [createIcon('square', 14), document.createTextNode(' Stop & Save')]);

    const adjustBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost',
      textContent: 'Stop & Adjust',
      onClick: () => openManualCorrectionModal(studyTimerEngine.timer || timer, {
        subjects,
        topics,
        onSaved: () => {
          if (onSessionSaved) onSessionSaved();
          else mount();
        },
      }),
    });

    const editDetailsBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost',
      onClick: () => openTimerContextModal(studyTimerEngine.timer || timer, {
        subjects,
        topics,
        onUpdated: () => mount(),
      }),
    }, [createIcon('edit', 14), document.createTextNode(' Edit Details')]);

    const discardBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost',
      textContent: 'Discard',
      onClick: async () => {
        const ok = await confirmDialog({
          title: 'Discard Active Timer?',
          message: 'Discard the current un-saved block? Already completed Pomodoro blocks remain saved.',
          confirmLabel: 'Discard',
          danger: true,
        });
        if (!ok) return;
        try {
          await studyTimerEngine.discard();
          showToast({ title: 'Timer discarded', type: 'info' });
          mount();
        } catch (err) {
          showToast({ title: 'Discard failed', message: err.message, type: 'error' });
        }
      },
    });

    const card = el('section', { className: `card study-panel study-timer-active${timer.phase !== 'focus' ? ' on-break' : ''}` }, [
      el('div', { className: 'study-timer-top' }, [
        el('div', {}, [
          el('div', { className: 'study-topic-title-line' }, [
            subj ? el('span', { className: 'study-color-dot', style: `background:${subj.color || 'var(--accent-primary)'}` }) : null,
            el('h3', { textContent: timer.title }),
            phaseBadge,
            statusBadge,
          ].filter(Boolean)),
          el('p', {
            className: 'study-muted-sub',
            textContent: [subj?.title || 'General Study', topic?.title ? `Topic: ${topic.title}` : null].filter(Boolean).join(' · '),
          }),
        ]),
        clockEl,
      ]),
      el('div', { className: 'study-progress-track study-progress-lg' }, [progressFill]),
      el('div', { className: 'study-timer-stats-row' }, [
        el('div', { className: 'study-timer-stat' }, [el('span', { textContent: 'Productive Study' }), prodValEl]),
        el('div', { className: 'study-timer-stat' }, [el('span', { textContent: 'Break Time (Separate)' }), breakValEl]),
        el('div', { className: 'study-timer-stat' }, [el('span', { textContent: 'Paused Time' }), pauseValEl]),
      ]),
      el('div', { className: 'study-timer-controls' }, [
        togglePauseBtn,
        skipBreakBtn,
        stopSaveBtn,
        adjustBtn,
        editDetailsBtn,
        discardBtn,
      ].filter(Boolean)),
    ]);

    host.replaceChildren(card);

    const onTimerEvent = (e) => {
      const detail = e?.detail || {};
      if (detail.completed || detail.stopped || detail.discarded || detail.phaseChanged) {
        if (onSessionSaved) onSessionSaved();
        else mount();
        return;
      }
      if (detail.timer) {
        updateLiveValues(detail.timer);
      }
    };
    window.addEventListener('study-timer:changed', onTimerEvent);
    const onRouteLeaving = () => {
      window.removeEventListener('study-timer:changed', onTimerEvent);
      window.removeEventListener('route:leaving', onRouteLeaving);
    };
    window.addEventListener('route:leaving', onRouteLeaving);
    cleanupListener = onRouteLeaving;
  }

  mount();
}
