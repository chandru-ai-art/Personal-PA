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

  const form = el('form', { className: 'form-grid' }, [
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
        const mins = Number(minsInput.value || 0);
        if (!Number.isFinite(mins) || mins < 1) {
          errorBox.textContent = 'Duration must be at least 1 minute.';
          errorBox.hidden = false;
          return;
        }
        const saved = await studyTimerEngine.stopAndSave({
          title: titleInput.value.trim() || timer.title,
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
    footer: [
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

    const durationFields = el('div', { className: 'study-timer-config-row' });
    if (configState.mode === 'countdown') {
      const cdInput = el('input', {
        className: 'form-control study-target-input',
        id: 'st-cd-mins',
        type: 'number',
        min: '1',
        max: '720',
        value: String(configState.countdownMinutes),
        'aria-label': 'Countdown minutes',
      });
      cdInput.addEventListener('input', () => {
        configState.countdownMinutes = Number(cdInput.value || 25);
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
      const fIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-focus', type: 'number', min: '5', max: '180', value: String(focusDefault) });
      const sIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-short', type: 'number', min: '1', max: '60', value: String(shortDefault) });
      const lIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-long', type: 'number', min: '5', max: '90', value: String(longDefault) });
      const cIn = el('input', { className: 'form-control study-mini-num', id: 'st-pomo-cycles', type: 'number', min: '1', max: '10', value: String(cyclesDefault) });
      fIn.addEventListener('input', () => { configState.focusMinutes = Number(fIn.value || 25); });
      sIn.addEventListener('input', () => { configState.shortBreakMinutes = Number(sIn.value || 5); });
      lIn.addEventListener('input', () => { configState.longBreakMinutes = Number(lIn.value || 15); });
      cIn.addEventListener('input', () => { configState.cycles = Number(cIn.value || 4); });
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
        const subj = subjectMap.get(configState.subjectId);
        const topic = topicMap.get(configState.topicId);
        const autoTitle = configState.title.trim() || topic?.title || subj?.title || 'Study Focus Session';
        await studyTimerEngine.start({
          mode: configState.mode,
          title: autoTitle,
          subjectId: configState.subjectId,
          topicId: configState.topicId,
          targetSeconds: Math.max(1, Number(configState.countdownMinutes || 25)) * 60,
          focusSeconds: Math.max(5, Number(configState.focusMinutes ?? focusDefault)) * 60,
          shortBreakSeconds: Math.max(1, Number(configState.shortBreakMinutes ?? shortDefault)) * 60,
          longBreakSeconds: Math.max(5, Number(configState.longBreakMinutes ?? longDefault)) * 60,
          sessionsBeforeLongBreak: Math.max(1, Number(configState.cycles ?? cyclesDefault)),
        });
        showToast({ title: 'Study timer started', message: autoTitle, type: 'success' });
        mount();
      },
    }, [createIcon('play', 15), document.createTextNode(' Start Session')]);

    const card = el('section', { className: 'card study-panel study-timer-card' }, [
      el('div', { className: 'study-panel-header' }, [
        el('div', {}, [
          el('h3', { textContent: 'Focus & Study Timer' }),
          el('p', { className: 'study-muted-sub', textContent: 'Timestamp-accurate timer with automatic restart recovery & separate break tracking.' }),
        ]),
        startBtn,
      ]),
      modePills,
      el('div', { className: 'form-grid study-timer-form-grid' }, [
        formField({ label: 'Session Title', id: 'st-setup-title', inputEl: titleInput }),
        formField({ label: 'Subject', id: 'st-setup-subj', inputEl: subjSelect }),
        formField({ label: 'Topic (Optional)', id: 'st-setup-topic', inputEl: topicSelect }),
      ]),
      durationFields,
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
        if (studyTimerEngine.timer?.status === 'running') {
          await studyTimerEngine.pause();
        } else {
          await studyTimerEngine.resume();
        }
        mount();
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
            await studyTimerEngine.skipBreak();
            mount();
          },
        })
      : null;

    const stopSaveBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: async () => {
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
        await studyTimerEngine.discard();
        mount();
      },
    });

    const card = el('section', { className: `card study-panel study-timer-active${timer.phase !== 'focus' ? ' on-break' : ''}` }, [
      el('div', { className: 'study-timer-top' }, [
        el('div', {}, [
          el('div', { className: 'study-topic-title-line' }, [
            subj ? el('span', { className: 'study-color-dot', style: `background:${subj.color || '#6366F1'}` }) : null,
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
